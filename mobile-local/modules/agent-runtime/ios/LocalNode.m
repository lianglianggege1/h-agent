#import "LocalNode.h"
#import <NodeMobile/NodeMobile.h>
@implementation LocalNode
+ (void)run:(NSString *)entry descriptor:(int)fd {
  // libuv expects contiguous, writable argv storage.
  NSArray *args = @[@"node", entry, [@(fd) stringValue]];
  NSMutableData *data = [NSMutableData data];
  char *argv[4] = {NULL};
  for (NSString *s in args) [data appendBytes:s.UTF8String length:strlen(s.UTF8String)+1];
  char *cursor = data.mutableBytes;
  for (int i = 0; i < 3; i++) { argv[i] = cursor; cursor += strlen(cursor) + 1; }
  node_start(3, argv);
  [data setLength:0];
}
@end
