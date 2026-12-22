#import <Foundation/Foundation.h>
@interface LocalNode : NSObject
+ (void)run:(NSString * _Nonnull)entry descriptor:(int)fd;
@end
