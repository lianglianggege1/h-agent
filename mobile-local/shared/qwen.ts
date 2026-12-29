export const modelFile = {
  name: "Qwen3-4B-Q4_K_M.gguf",
  bytes: 2497280256,
  sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
  url: "https://modelscope.cn/models/Qwen/Qwen3-4B-GGUF/resolve/8cca206c792af04f8d452368bd30b43ec18007f1/Qwen3-4B-Q4_K_M.gguf",
};
export type LocalRequest = {
  prompt: string;
  limit: number;
  silent?: boolean;
  choices?: string[];
  schema?: Record<string, unknown>;
};

export const backends = ["auto", "local", "cloud"] as const;
export type Backend = (typeof backends)[number];
