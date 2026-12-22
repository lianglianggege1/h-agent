#include <jni.h>
#include <string>
namespace node { int Start(int argc, char** argv); }

extern "C" JNIEXPORT jint JNICALL
Java_local_hagent_runtime_AgentRuntimeModule_runNode(JNIEnv* env, jobject, jstring script, jint fd) {
  const char* path = env->GetStringUTFChars(script, nullptr);
  if (!path) return -1;
  std::string args("node\0",5);
  args += path;
  env->ReleaseStringUTFChars(script,path);
  args += '\0';
  const size_t offset = args.size();
  args += std::to_string(fd);
  char* argv[] = { &args[0], &args[5], &args[offset], nullptr };
  return node::Start(3,argv);
}
