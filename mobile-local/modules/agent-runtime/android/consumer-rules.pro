-keep class local.hagent.runtime.AgentRuntimeModule { *; }

# Keep the native Qwen bridge and JNI entry points in release builds.
-keep class com.rnllama.** { *; }
