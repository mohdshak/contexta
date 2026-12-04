#import <ApplicationServices/ApplicationServices.h>
#import <Cocoa/Cocoa.h>
#import <math.h>
#import <stdio.h>

static pid_t gIgnorePid = -1;
static NSPoint gMouseDownLoc = {0, 0};
static BOOL gMouseDownValid = NO;
static BOOL gWasDragged = NO;
static NSTimeInterval gLastEmitTime = 0;
static NSString *gLastEmittedSig = @"";
static NSString *gLastSelectedText = @"";
static NSMutableSet<NSNumber *> *gAxEnabledPids = nil;
static NSTimer *gSettleTimer = nil;

static void emitJson(NSDictionary *dict) {
  NSError *err = nil;
  NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:&err];
  if (!data || err) return;
  NSString *line = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  if (!line) return;
  fprintf(stdout, "%s\n", [line UTF8String]);
  fflush(stdout);
}

static void emitDebounced(NSDictionary *dict, NSString *sig) {
  NSTimeInterval now = [NSDate timeIntervalSinceReferenceDate];
  if ([sig isEqualToString:gLastEmittedSig] && (now - gLastEmitTime) < 1.2) {
    return;
  }
  gLastEmittedSig = sig;
  gLastEmitTime = now;
  emitJson(dict);
}

static id copyAxAttr(AXUIElementRef el, CFStringRef attr) {
  if (!el) return nil;
  CFTypeRef val = NULL;
  AXError err = AXUIElementCopyAttributeValue(el, attr, &val);
  if (err != kAXErrorSuccess || !val) return nil;
  return CFBridgingRelease(val);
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
  NSString *trimmed = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (trimmed.length < 8 || trimmed.length > 2048) return NO;
  if ([trimmed rangeOfCharacterFromSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].location != NSNotFound) {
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
               ? [(NSString *)rawUrl stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]]
               : nil;
  }
  return nil;
}

static BOOL getAxFrame(AXUIElementRef el, CGRect *outRect) {
  if (!el || !outRect) return NO;
  CFTypeRef posRef = NULL;
  CFTypeRef sizeRef = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXPositionAttribute, &posRef) != kAXErrorSuccess || !posRef) {
    return NO;
  }
  if (AXUIElementCopyAttributeValue(el, kAXSizeAttribute, &sizeRef) != kAXErrorSuccess || !sizeRef) {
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
  // Screen 0 in AppKit [NSScreen screens] is always the primary screen with global (0,0).
  return screens[0].frame.size.height;
}

static CGPoint appKitPointToTopLeftGlobal(NSPoint pt) {
  CGFloat h = primaryScreenHeight();
  return CGPointMake(pt.x, h - pt.y);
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
  id selected = copyAxAttr(focusedEl, kAXSelectedTextAttribute);
  CFRelease(focusedEl);

  if (![selected isKindOfClass:[NSString class]]) return nil;
  NSString *trimmed = [(NSString *)selected stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (trimmed.length < 2) return nil;
  return trimmed;
}

static NSDictionary *inspectElementAtGlobalPoint(CGPoint pt) {
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (!sys) return nil;

  AXUIElementRef hit = NULL;
  AXError err = AXUIElementCopyElementAtPosition(sys, (float)pt.x, (float)pt.y, &hit);
  CFRelease(sys);
  if (err != kAXErrorSuccess || !hit) return nil;

  AXUIElementRef current = hit;
  CFRetain(current);
  CFRelease(hit);

  pid_t hitPid = 0;
  AXUIElementGetPid(current, &hitPid);
  if (hitPid == gIgnorePid) {
    CFRelease(current);
    return nil;
  }

  NSRunningApplication *owner = [NSRunningApplication runningApplicationWithProcessIdentifier:hitPid];
  NSString *bundleId = owner.bundleIdentifier ?: @"";
  if ([bundleId isEqualToString:@"com.apple.dock"] ||
      [bundleId isEqualToString:@"com.apple.controlcenter"] ||
      [bundleId isEqualToString:@"com.apple.notificationcenterui"]) {
    CFRelease(current);
    return nil;
  }

  NSDictionary *found = nil;
  for (int depth = 0; depth < 4 && current; depth++) {
    id roleObj = copyAxAttr(current, kAXRoleAttribute);
    NSString *role = [roleObj isKindOfClass:[NSString class]] ? (NSString *)roleObj : @"";

    if ([role isEqualToString:(__bridge NSString *)kAXImageRole]) {
      CGRect frame = CGRectZero;
      if (getAxFrame(current, &frame)) {
        CGFloat maxScreenW = [NSScreen mainScreen].frame.size.width;
        CGFloat maxScreenH = [NSScreen mainScreen].frame.size.height;
        BOOL reasonableSize = (frame.size.width >= 44.0 && frame.size.height >= 44.0);
        BOOL notWholeDesktop =
            !(frame.size.width >= maxScreenW * 0.96 && frame.size.height >= maxScreenH * 0.96);
        if (reasonableSize && notWholeDesktop) {
          id titleObj = copyAxAttr(current, kAXDescriptionAttribute) ?: copyAxAttr(current, kAXTitleAttribute);
          NSString *title = [titleObj isKindOfClass:[NSString class]] ? (NSString *)titleObj : @"";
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
        found = @{
          @"type" : @"url",
          @"url" : urlStr,
        };
        break;
      }
    }

    CFTypeRef parentRef = NULL;
    if (AXUIElementCopyAttributeValue(current, kAXParentAttribute, &parentRef) != kAXErrorSuccess || !parentRef) {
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
      if (looksLikeHttpUrl(selected)) {
        emitDebounced(@{@"type" : @"url", @"url" : selected},
                      [NSString stringWithFormat:@"url:%@", selected]);
      } else {
        emitDebounced(@{@"type" : @"text", @"content" : selected},
                      [NSString stringWithFormat:@"text:%@", selected]);
      }
      return;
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

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    BOOL probeOnly = NO;
    BOOL watchMode = NO;

    for (int i = 1; i < argc; i++) {
      NSString *arg = [NSString stringWithUTF8String:argv[i]];
      if ([arg isEqualToString:@"--probe"]) {
        probeOnly = YES;
      } else if ([arg isEqualToString:@"--watch"]) {
        watchMode = YES;
      } else if ([arg isEqualToString:@"--ignore-pid"] && i + 1 < argc) {
        gIgnorePid = (pid_t)atoi(argv[++i]);
      }
    }

    if (probeOnly) {
      if (!AXIsProcessTrusted()) {
        emitJson(@{@"ok" : @NO, @"reason" : @"AX_NOT_TRUSTED"});
        return 0;
      }
      NSString *selected = readFocusedSelectedText();
      if (selected) {
        if (looksLikeHttpUrl(selected)) {
          emitJson(@{@"ok" : @YES, @"type" : @"url", @"url" : selected});
        } else {
          emitJson(@{@"ok" : @YES, @"type" : @"text", @"content" : selected});
        }
      } else {
        emitJson(@{@"ok" : @NO, @"reason" : @"NO_SELECTION"});
      }
      return 0;
    }

    if (!watchMode) {
      emitJson(@{@"ok" : @YES, @"axTrusted" : @(AXIsProcessTrusted())});
      return 0;
    }

    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];

    emitJson(@{@"type" : @"ready", @"axTrusted" : @(AXIsProcessTrusted())});

    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown
                                           handler:^(NSEvent *ev) {
                                             gMouseDownLoc = [NSEvent mouseLocation];
                                             gMouseDownValid = YES;
                                             gWasDragged = NO;
                                             (void)ev;
                                           }];

    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDragged
                                           handler:^(__unused NSEvent *ev) {
                                             if (!gMouseDownValid) return;
                                             NSPoint cur = [NSEvent mouseLocation];
                                             CGFloat dx = cur.x - gMouseDownLoc.x;
                                             CGFloat dy = cur.y - gMouseDownLoc.y;
                                             if (hypot(dx, dy) >= 8.0) {
                                               gWasDragged = YES;
                                             }
                                           }];

    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseUp
                                           handler:^(NSEvent *ev) {
                                             NSPoint loc = [NSEvent mouseLocation];
                                             BOOL isMultiClick = ev.clickCount >= 2;
                                             BOOL inspectTarget = (!gWasDragged && !isMultiClick);
                                             gMouseDownValid = NO;
                                             scheduleSettle(inspectTarget, loc, 0.16);
                                           }];

    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyUp
                                           handler:^(NSEvent *ev) {
                                             NSEventModifierFlags flags = ev.modifierFlags;
                                             BOOL shiftHeld = (flags & NSEventModifierFlagShift) != 0;
                                             BOOL cmdA = ((flags & NSEventModifierFlagCommand) != 0) &&
                                                         (ev.keyCode == 0);
                                             if (shiftHeld || cmdA) {
                                               scheduleSettle(NO, NSZeroPoint, 0.18);
                                             }
                                           }];

    [app run];
  }
  return 0;
}
