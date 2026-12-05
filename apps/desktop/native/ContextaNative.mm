#import <ApplicationServices/ApplicationServices.h>
#import <Cocoa/Cocoa.h>
#include <node_api.h>
#include <math.h>
#include <string.h>

static pid_t gIgnorePid = -1;
static pid_t gLastExternalPid = -1;
static NSPoint gMouseDownLoc = {0, 0};
static BOOL gMouseDownValid = NO;
static BOOL gWasDragged = NO;
static NSTimeInterval gLastEmitTime = 0;
static NSString *gLastEmittedSig = @"";
static NSString *gLastSelectedText = @"";
static NSMutableSet<NSNumber *> *gAxEnabledPids = nil;
static NSTimer *gSettleTimer = nil;
static id gDownMonitor = nil;
static id gDragMonitor = nil;
static id gUpMonitor = nil;
static id gKeyMonitor = nil;
static id gActivateObserver = nil;
static napi_threadsafe_function gTsfn = NULL;

static void emitDictionaryToJs(NSDictionary *dict) {
  if (!gTsfn || !dict) return;
  NSError *err = nil;
  NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:&err];
  if (!data || err) return;
  NSString *jsonStr = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  if (!jsonStr) return;
  char *copy = strdup([jsonStr UTF8String]);
  if (!copy) return;
  if (napi_call_threadsafe_function(gTsfn, copy, napi_tsfn_nonblocking) != napi_ok) {
    free(copy);
  }
}

static void emitDebounced(NSDictionary *dict, NSString *sig) {
  NSTimeInterval now = [NSDate timeIntervalSinceReferenceDate];
  if ([sig isEqualToString:gLastEmittedSig] && (now - gLastEmitTime) < 1.2) {
    return;
  }
  gLastEmittedSig = sig;
  gLastEmitTime = now;
  emitDictionaryToJs(dict);
}

static id copyAxAttr(AXUIElementRef el, CFStringRef attr) {
  if (!el) return nil;
  CFTypeRef val = NULL;
  AXError err = AXUIElementCopyAttributeValue(el, attr, &val);
  if (err != kAXErrorSuccess || !val) return nil;
  return CFBridgingRelease(val);
}

static NSString *copyAxStringAttr(AXUIElementRef el, CFStringRef attr) {
  id obj = copyAxAttr(el, attr);
  if (![obj isKindOfClass:[NSString class]]) return nil;
  NSString *trimmed =
      [(NSString *)obj stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  return trimmed.length > 0 ? trimmed : nil;
}

static void ensureAppAxEnabled(pid_t pid) {
  if (pid <= 0 || pid == gIgnorePid) return;
  if (!gAxEnabledPids) gAxEnabledPids = [NSMutableSet set];
  NSNumber *key = @(pid);
  if ([gAxEnabledPids containsObject:key]) return;
  [gAxEnabledPids addObject:key];

  AXUIElementRef appEl = AXUIElementCreateApplication(pid);
  if (!appEl) return;
  AXUIElementSetAttributeValue(appEl, CFSTR("AXEnhancedUserInterface"), kCFBooleanTrue);
  AXUIElementSetAttributeValue(appEl, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  CFRelease(appEl);
}

static BOOL looksLikeHttpUrl(NSString *raw) {
  if (!raw) return NO;
  NSString *trimmed =
      [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (trimmed.length < 8 || trimmed.length > 2048) return NO;
  if ([trimmed rangeOfCharacterFromSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].location !=
      NSNotFound) {
    return NO;
  }
  NSString *lower = [trimmed lowercaseString];
  return [lower hasPrefix:@"http://"] || [lower hasPrefix:@"https://"];
}

static NSString *extractUrlString(id rawUrl) {
  if (!rawUrl) return nil;
  if ([rawUrl isKindOfClass:[NSURL class]]) {
    NSString *abs = [(NSURL *)rawUrl absoluteString];
    return looksLikeHttpUrl(abs) ? abs : nil;
  }
  if ([rawUrl isKindOfClass:[NSString class]]) {
    return looksLikeHttpUrl((NSString *)rawUrl)
               ? [(NSString *)rawUrl
                     stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]]
               : nil;
  }
  return nil;
}

static BOOL getAxFrame(AXUIElementRef el, CGRect *outRect) {
  if (!el || !outRect) return NO;
  CFTypeRef posRef = NULL;
  CFTypeRef sizeRef = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXPositionAttribute, &posRef) != kAXErrorSuccess ||
      !posRef) {
    return NO;
  }
  if (AXUIElementCopyAttributeValue(el, kAXSizeAttribute, &sizeRef) != kAXErrorSuccess ||
      !sizeRef) {
    CFRelease(posRef);
    return NO;
  }
  CGPoint pos = CGPointZero;
  CGSize size = CGSizeZero;
  BOOL okPos = AXValueGetValue((AXValueRef)posRef, kAXValueTypeCGPoint, &pos);
  BOOL okSize = AXValueGetValue((AXValueRef)sizeRef, kAXValueTypeCGSize, &size);
  CFRelease(posRef);
  CFRelease(sizeRef);
  if (!okPos || !okSize) return NO;
  *outRect = CGRectMake(pos.x, pos.y, size.width, size.height);
  return YES;
}

static CGFloat primaryScreenHeight(void) {
  NSArray<NSScreen *> *screens = [NSScreen screens];
  if (screens.count == 0) return 0;
  return screens[0].frame.size.height;
}

static CGPoint appKitPointToTopLeftGlobal(NSPoint pt) {
  CGFloat h = primaryScreenHeight();
  return CGPointMake(pt.x, h - pt.y);
}

static BOOL isIgnoredUiChromeRole(NSString *role, NSString *subrole) {
  if ([subrole isEqualToString:@"AXSecureTextField"]) return YES;
  static NSSet<NSString *> *ignoredRoles = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    ignoredRoles = [NSSet setWithArray:@[
      @"AXButton",
      @"AXPopUpButton",
      @"AXTabButton",
      @"AXMenuButton",
      @"AXMenuItem",
      @"AXMenuBarItem",
      @"AXMenu",
      @"AXMenuBar",
      @"AXToolbar",
      @"AXCheckBox",
      @"AXRadioButton",
      @"AXSlider",
      @"AXIncrementor",
      @"AXScrollBar",
      @"AXSplitter",
      @"AXCloseButton",
      @"AXMinimizeButton",
      @"AXZoomButton",
      @"AXFullScreenButton",
    ]];
  });
  return [ignoredRoles containsObject:role];
}

static NSString *readLineAtCaretInTextArea(AXUIElementRef el) {
  CFTypeRef rangeRef = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXSelectedTextRangeAttribute, &rangeRef) !=
          kAXErrorSuccess ||
      !rangeRef) {
    return nil;
  }
  CFRange selRange = CFRangeMake(0, 0);
  BOOL okRange = AXValueGetValue((AXValueRef)rangeRef, kAXValueTypeCFRange, &selRange);
  CFRelease(rangeRef);
  if (!okRange || selRange.location == kCFNotFound) return nil;

  CFTypeRef lineNumRef = NULL;
  NSNumber *idxNum = @(selRange.location);
  if (AXUIElementCopyParameterizedAttributeValue(el, kAXLineForIndexParameterizedAttribute,
                                                 (__bridge CFTypeRef)idxNum,
                                                 &lineNumRef) != kAXErrorSuccess ||
      !lineNumRef) {
    return nil;
  }

  CFTypeRef lineRangeRef = NULL;
  AXError errRange = AXUIElementCopyParameterizedAttributeValue(
      el, kAXRangeForLineParameterizedAttribute, lineNumRef, &lineRangeRef);
  CFRelease(lineNumRef);
  if (errRange != kAXErrorSuccess || !lineRangeRef) return nil;

  CFTypeRef lineStrRef = NULL;
  AXError errStr = AXUIElementCopyParameterizedAttributeValue(
      el, kAXStringForRangeParameterizedAttribute, lineRangeRef, &lineStrRef);
  CFRelease(lineRangeRef);
  if (errStr != kAXErrorSuccess || !lineStrRef) return nil;

  id strObj = CFBridgingRelease(lineStrRef);
  if (![strObj isKindOfClass:[NSString class]]) return nil;
  NSString *trimmed =
      [(NSString *)strObj stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  return trimmed.length >= 2 ? trimmed : nil;
}

static NSString *readFocusedSelectedText(void) {
  NSRunningApplication *front = [[NSWorkspace sharedWorkspace] frontmostApplication];
  if (!front || front.processIdentifier == gIgnorePid) return nil;

  ensureAppAxEnabled(front.processIdentifier);

  AXUIElementRef appEl = AXUIElementCreateApplication(front.processIdentifier);
  if (!appEl) return nil;

  CFTypeRef focusedRef = NULL;
  AXError err = AXUIElementCopyAttributeValue(appEl, kAXFocusedUIElementAttribute, &focusedRef);
  CFRelease(appEl);
  if (err != kAXErrorSuccess || !focusedRef) return nil;

  AXUIElementRef focusedEl = (AXUIElementRef)focusedRef;
  NSString *subrole = copyAxStringAttr(focusedEl, kAXSubroleAttribute) ?: @"";
  if ([subrole isEqualToString:@"AXSecureTextField"]) {
    CFRelease(focusedEl);
    return nil;
  }

  NSString *selected = copyAxStringAttr(focusedEl, kAXSelectedTextAttribute);
  CFRelease(focusedEl);

  if (!selected || selected.length < 2 || selected.length > 12000) return nil;
  return selected;
}

static NSDictionary *classifyTextOrUrl(NSString *text) {
  if (!text || text.length < 2 || text.length > 12000) return nil;
  if (looksLikeHttpUrl(text)) {
    return @{@"type" : @"url", @"url" : text};
  }
  return @{@"type" : @"text", @"content" : text};
}

static NSDictionary *inspectElementAtGlobalPoint(CGPoint pt) {
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (!sys) return nil;

  AXUIElementRef hit = NULL;
  AXError err = AXUIElementCopyElementAtPosition(sys, (float)pt.x, (float)pt.y, &hit);
  CFRelease(sys);
  if (err != kAXErrorSuccess || !hit) return nil;

  pid_t hitPid = 0;
  AXUIElementGetPid(hit, &hitPid);
  if (hitPid == gIgnorePid) {
    CFRelease(hit);
    return nil;
  }

  ensureAppAxEnabled(hitPid);

  NSRunningApplication *owner =
      [NSRunningApplication runningApplicationWithProcessIdentifier:hitPid];
  NSString *bundleId = owner.bundleIdentifier ?: @"";
  if ([bundleId isEqualToString:@"com.apple.dock"] ||
      [bundleId isEqualToString:@"com.apple.controlcenter"] ||
      [bundleId isEqualToString:@"com.apple.notificationcenterui"]) {
    CFRelease(hit);
    return nil;
  }

  AXUIElementRef current = hit;
  CFRetain(current);
  CFRelease(hit);

  NSDictionary *found = nil;
  for (int depth = 0; depth < 4 && current; depth++) {
    NSString *role = copyAxStringAttr(current, kAXRoleAttribute) ?: @"";
    NSString *subrole = copyAxStringAttr(current, kAXSubroleAttribute) ?: @"";

    if ([subrole isEqualToString:@"AXSecureTextField"]) {
      break;
    }

    if ([role isEqualToString:(__bridge NSString *)kAXImageRole]) {
      CGRect frame = CGRectZero;
      if (getAxFrame(current, &frame)) {
        CGFloat maxScreenW = [NSScreen screens][0].frame.size.width;
        CGFloat maxScreenH = [NSScreen screens][0].frame.size.height;
        BOOL reasonableSize = (frame.size.width >= 44.0 && frame.size.height >= 44.0);
        BOOL notWholeDesktop =
            !(frame.size.width >= maxScreenW * 0.94 && frame.size.height >= maxScreenH * 0.94);
        if (reasonableSize && notWholeDesktop) {
          NSString *title = copyAxStringAttr(current, kAXDescriptionAttribute) ?:
                            copyAxStringAttr(current, kAXTitleAttribute) ?:
                            @"";
          found = @{
            @"type" : @"image",
            @"x" : @(round(frame.origin.x)),
            @"y" : @(round(frame.origin.y)),
            @"width" : @(round(frame.size.width)),
            @"height" : @(round(frame.size.height)),
            @"title" : title,
          };
          break;
        }
      }
    }

    if ([role isEqualToString:@"AXLink"]) {
      id urlAttr = copyAxAttr(current, kAXURLAttribute);
      NSString *urlStr = extractUrlString(urlAttr);
      if (urlStr) {
        found = @{@"type" : @"url", @"url" : urlStr};
        break;
      }
      NSString *linkText = copyAxStringAttr(current, kAXTitleAttribute) ?:
                           copyAxStringAttr(current, kAXDescriptionAttribute) ?:
                           copyAxStringAttr(current, kAXValueAttribute);
      found = classifyTextOrUrl(linkText);
      if (found) break;
    }

    if (isIgnoredUiChromeRole(role, subrole)) {
      break;
    }

    if (depth == 0) {
      if ([role isEqualToString:(__bridge NSString *)kAXStaticTextRole] ||
          [role isEqualToString:@"AXHeading"]) {
        NSString *textVal = copyAxStringAttr(current, kAXValueAttribute) ?:
                            copyAxStringAttr(current, kAXTitleAttribute) ?:
                            copyAxStringAttr(current, kAXDescriptionAttribute);
        found = classifyTextOrUrl(textVal);
        if (found) break;
      } else if ([role isEqualToString:(__bridge NSString *)kAXTextFieldRole] ||
                 [role isEqualToString:(__bridge NSString *)kAXComboBoxRole]) {
        NSString *fieldVal = copyAxStringAttr(current, kAXValueAttribute);
        if (looksLikeHttpUrl(fieldVal)) {
          found = @{@"type" : @"url", @"url" : fieldVal};
          break;
        }
      } else if ([role isEqualToString:(__bridge NSString *)kAXTextAreaRole]) {
        NSString *lineText = readLineAtCaretInTextArea(current);
        found = classifyTextOrUrl(lineText);
        if (found) break;
      }
    }

    CFTypeRef parentRef = NULL;
    if (AXUIElementCopyAttributeValue(current, kAXParentAttribute, &parentRef) != kAXErrorSuccess ||
        !parentRef) {
      break;
    }
    CFRelease(current);
    current = (AXUIElementRef)parentRef;
  }

  if (current) CFRelease(current);
  return found;
}

static BOOL isPointOverIgnoredPid(CGPoint pt) {
  if (gIgnorePid <= 0) return NO;
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (!sys) return NO;
  AXUIElementRef hit = NULL;
  AXError err = AXUIElementCopyElementAtPosition(sys, (float)pt.x, (float)pt.y, &hit);
  CFRelease(sys);
  if (err != kAXErrorSuccess || !hit) return NO;
  pid_t hitPid = 0;
  AXUIElementGetPid(hit, &hitPid);
  CFRelease(hit);
  return hitPid == gIgnorePid;
}

static void handleSettledInteraction(BOOL checkClickTarget, NSPoint appKitMouseLoc) {
  if (!AXIsProcessTrusted()) return;

  CGPoint globalPt = appKitPointToTopLeftGlobal(appKitMouseLoc);
  if (isPointOverIgnoredPid(globalPt)) {
    return;
  }

  NSRunningApplication *front = [[NSWorkspace sharedWorkspace] frontmostApplication];
  if (front && front.processIdentifier == gIgnorePid) {
    return;
  }

  NSString *selected = readFocusedSelectedText();
  if (selected) {
    if (![selected isEqualToString:gLastSelectedText]) {
      gLastSelectedText = selected;
      NSDictionary *payload = classifyTextOrUrl(selected);
      if (payload) {
        NSString *sig = [NSString stringWithFormat:@"sel:%@", selected];
        emitDebounced(payload, sig);
        return;
      }
    }
  } else {
    gLastSelectedText = @"";
  }

  if (checkClickTarget) {
    NSDictionary *target = inspectElementAtGlobalPoint(globalPt);
    if (target) {
      NSString *type = target[@"type"];
      if ([type isEqualToString:@"image"]) {
        NSString *sig = [NSString stringWithFormat:@"img:%@:%@:%@:%@",
                                                   target[@"x"], target[@"y"],
                                                   target[@"width"], target[@"height"]];
        emitDebounced(target, sig);
      } else if ([type isEqualToString:@"url"]) {
        emitDebounced(target, [NSString stringWithFormat:@"url:%@", target[@"url"]]);
      } else if ([type isEqualToString:@"text"]) {
        emitDebounced(target, [NSString stringWithFormat:@"click-text:%@", target[@"content"]]);
      }
    }
  }
}

static void scheduleSettle(BOOL checkClickTarget, NSPoint mouseLoc, NSTimeInterval delay) {
  if (gSettleTimer) {
    [gSettleTimer invalidate];
    gSettleTimer = nil;
  }
  gSettleTimer = [NSTimer scheduledTimerWithTimeInterval:delay
                                                 repeats:NO
                                                   block:^(__unused NSTimer *t) {
                                                     gSettleTimer = nil;
                                                     handleSettledInteraction(checkClickTarget, mouseLoc);
                                                   }];
}

static void callJsFromTsfn(napi_env env, napi_value js_cb, void *context, void *data) {
  (void)context;
  char *jsonCStr = (char *)data;
  if (!env || !js_cb || !jsonCStr) {
    if (jsonCStr) free(jsonCStr);
    return;
  }
  napi_value undefinedVal = NULL;
  napi_value argStr = NULL;
  napi_get_undefined(env, &undefinedVal);
  napi_create_string_utf8(env, jsonCStr, NAPI_AUTO_LENGTH, &argStr);
  napi_call_function(env, undefinedVal, js_cb, 1, &argStr, NULL);
  free(jsonCStr);
}

static void stopWatchInternal(void) {
  if (gSettleTimer) {
    [gSettleTimer invalidate];
    gSettleTimer = nil;
  }
  if (gDownMonitor) {
    [NSEvent removeMonitor:gDownMonitor];
    gDownMonitor = nil;
  }
  if (gDragMonitor) {
    [NSEvent removeMonitor:gDragMonitor];
    gDragMonitor = nil;
  }
  if (gUpMonitor) {
    [NSEvent removeMonitor:gUpMonitor];
    gUpMonitor = nil;
  }
  if (gKeyMonitor) {
    [NSEvent removeMonitor:gKeyMonitor];
    gKeyMonitor = nil;
  }
  if (gActivateObserver) {
    [[[NSWorkspace sharedWorkspace] notificationCenter] removeObserver:gActivateObserver];
    gActivateObserver = nil;
  }
  if (gTsfn) {
    napi_release_threadsafe_function(gTsfn, napi_tsfn_abort);
    gTsfn = NULL;
  }
}

static napi_value jsIsAxTrusted(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value out = NULL;
  napi_get_boolean(env, AXIsProcessTrusted(), &out);
  return out;
}

static napi_value jsProbeSelection(napi_env env, napi_callback_info info) {
  (void)info;
  if (!AXIsProcessTrusted()) {
    napi_value nullVal = NULL;
    napi_get_null(env, &nullVal);
    return nullVal;
  }
  NSString *selected = readFocusedSelectedText();
  NSDictionary *payload = classifyTextOrUrl(selected);
  if (!payload) {
    napi_value nullVal = NULL;
    napi_get_null(env, &nullVal);
    return nullVal;
  }
  NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
  if (!data) {
    napi_value nullVal = NULL;
    napi_get_null(env, &nullVal);
    return nullVal;
  }
  NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  napi_value strVal = NULL;
  napi_create_string_utf8(env, [json UTF8String], NAPI_AUTO_LENGTH, &strVal);
  return strVal;
}

static BOOL postCommandKey(CGKeyCode keyCode) {
  if (!AXIsProcessTrusted()) {
    return NO;
  }
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (!src) {
    return NO;
  }
  CGEventRef down = CGEventCreateKeyboardEvent(src, keyCode, true);
  CGEventRef up = CGEventCreateKeyboardEvent(src, keyCode, false);
  if (down && up) {
    CGEventSetFlags(down, kCGEventFlagMaskCommand);
    CGEventSetFlags(up, kCGEventFlagMaskCommand);
    CGEventPost(kCGHIDEventTap, down);
    CGEventPost(kCGHIDEventTap, up);
  }
  if (down) CFRelease(down);
  if (up) CFRelease(up);
  CFRelease(src);
  return YES;
}

static napi_value jsSimulateCopy(napi_env env, napi_callback_info info) {
  (void)info;
  // Virtual key 0x08 is 'c' on US/ANSI keyboards.
  BOOL ok = postCommandKey((CGKeyCode)0x08);
  napi_value out = NULL;
  napi_get_boolean(env, ok, &out);
  return out;
}

static napi_value jsSimulatePaste(napi_env env, napi_callback_info info) {
  (void)info;
  // Virtual key 0x09 is 'v' on US/ANSI keyboards.
  BOOL ok = postCommandKey((CGKeyCode)0x09);
  napi_value out = NULL;
  napi_get_boolean(env, ok, &out);
  return out;
}

static napi_value jsActivateLastApp(napi_env env, napi_callback_info info) {
  (void)info;
  NSRunningApplication *front = [[NSWorkspace sharedWorkspace] frontmostApplication];
  BOOL activated = NO;
  if (front && front.processIdentifier != gIgnorePid) {
    gLastExternalPid = front.processIdentifier;
    activated = YES;
  } else if (gLastExternalPid > 0 && gLastExternalPid != gIgnorePid) {
    NSRunningApplication *prev =
        [NSRunningApplication runningApplicationWithProcessIdentifier:gLastExternalPid];
    if (prev && !prev.terminated) {
      activated = [prev activateWithOptions:0];
    }
  }
  napi_value out = NULL;
  napi_get_boolean(env, activated, &out);
  return out;
}

static napi_value jsStartWatch(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2] = {NULL, NULL};
  napi_get_cb_info(env, info, &argc, args, NULL, NULL);

  stopWatchInternal();

  if (argc >= 1) {
    int32_t pidVal = -1;
    if (napi_get_value_int32(env, args[0], &pidVal) == napi_ok) {
      gIgnorePid = (pid_t)pidVal;
    }
  }
  if (argc < 2) {
    napi_value falseVal = NULL;
    napi_get_boolean(env, false, &falseVal);
    return falseVal;
  }

  napi_value workName = NULL;
  napi_create_string_utf8(env, "ContextaAxWatch", NAPI_AUTO_LENGTH, &workName);
  if (napi_create_threadsafe_function(env, args[1], NULL, workName, 0, 1, NULL, NULL, NULL,
                                      callJsFromTsfn, &gTsfn) != napi_ok) {
    napi_value falseVal = NULL;
    napi_get_boolean(env, false, &falseVal);
    return falseVal;
  }

  NSRunningApplication *frontNow = [[NSWorkspace sharedWorkspace] frontmostApplication];
  if (frontNow) {
    if (frontNow.processIdentifier != gIgnorePid) {
      gLastExternalPid = frontNow.processIdentifier;
    }
    ensureAppAxEnabled(frontNow.processIdentifier);
  }

  gActivateObserver = [[[NSWorkspace sharedWorkspace] notificationCenter]
      addObserverForName:NSWorkspaceDidActivateApplicationNotification
                  object:nil
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *note) {
                NSRunningApplication *app =
                    note.userInfo[NSWorkspaceApplicationKey];
                if (app) {
                  if (app.processIdentifier != gIgnorePid) {
                    gLastExternalPid = app.processIdentifier;
                  }
                  ensureAppAxEnabled(app.processIdentifier);
                }
              }];

  gDownMonitor = [NSEvent
      addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown
                                    handler:^(__unused NSEvent *ev) {
                                      gMouseDownLoc = [NSEvent mouseLocation];
                                      gMouseDownValid = YES;
                                      gWasDragged = NO;
                                      NSRunningApplication *front =
                                          [[NSWorkspace sharedWorkspace] frontmostApplication];
                                      if (front) ensureAppAxEnabled(front.processIdentifier);
                                    }];

  gDragMonitor = [NSEvent
      addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDragged
                                    handler:^(__unused NSEvent *ev) {
                                      if (!gMouseDownValid) return;
                                      NSPoint cur = [NSEvent mouseLocation];
                                      CGFloat dx = cur.x - gMouseDownLoc.x;
                                      CGFloat dy = cur.y - gMouseDownLoc.y;
                                      if (hypot(dx, dy) >= 8.0) {
                                        gWasDragged = YES;
                                      }
                                    }];

  gUpMonitor = [NSEvent
      addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseUp
                                    handler:^(NSEvent *ev) {
                                      NSPoint loc = [NSEvent mouseLocation];
                                      BOOL isMultiClick = ev.clickCount >= 2;
                                      BOOL inspectTarget = (!gWasDragged && !isMultiClick);
                                      gMouseDownValid = NO;
                                      scheduleSettle(inspectTarget, loc, 0.16);
                                    }];

  gKeyMonitor = [NSEvent
      addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyUp
                                    handler:^(NSEvent *ev) {
                                      NSEventModifierFlags flags = ev.modifierFlags;
                                      BOOL shiftHeld = (flags & NSEventModifierFlagShift) != 0;
                                      BOOL cmdA =
                                          ((flags & NSEventModifierFlagCommand) != 0) &&
                                          (ev.keyCode == 0);
                                      if (shiftHeld || cmdA) {
                                        scheduleSettle(NO, NSZeroPoint, 0.18);
                                      }
                                    }];

  napi_value trueVal = NULL;
  napi_get_boolean(env, true, &trueVal);
  return trueVal;
}

static napi_value jsStopWatch(napi_env env, napi_callback_info info) {
  (void)info;
  stopWatchInternal();
  napi_value undef = NULL;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value initModule(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
      {"isAxTrusted", NULL, jsIsAxTrusted, NULL, NULL, NULL, napi_default_method, NULL},
      {"probeSelection", NULL, jsProbeSelection, NULL, NULL, NULL, napi_default_method, NULL},
      {"simulateCopy", NULL, jsSimulateCopy, NULL, NULL, NULL, napi_default_method, NULL},
      {"simulatePaste", NULL, jsSimulatePaste, NULL, NULL, NULL, napi_default_method, NULL},
      {"activateLastApp", NULL, jsActivateLastApp, NULL, NULL, NULL, napi_default_method, NULL},
      {"startWatch", NULL, jsStartWatch, NULL, NULL, NULL, napi_default_method, NULL},
      {"stopWatch", NULL, jsStopWatch, NULL, NULL, NULL, napi_default_method, NULL},
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

NAPI_MODULE(contexta_native, initModule)
