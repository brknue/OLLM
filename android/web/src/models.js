// Models for phones: small GGUF files that run in wllama (llama.cpp in the app). Sizes and SHA-256
// are from Hugging Face (all Apache-2.0, no sign-in). minRam is the phone's total RAM in GB that the
// model needs with room left for Android; speed is a rough guide for a mid-range phone CPU.
export const MODELS = [
  { id: 'qwen3.5-0.8b', name: 'Qwen3.5 0.8B', family: 'qwen3.5', repo: 'unsloth/Qwen3.5-0.8B-GGUF', file: 'Qwen3.5-0.8B-Q4_K_M.gguf', size: 532517120, sha256: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517', minRam: 3, speed: 'fast', about: 'Smallest and fastest. Good for quick answers, short texts and simple questions.' },
  { id: 'qwen3.5-2b', name: 'Qwen3.5 2B', family: 'qwen3.5', repo: 'unsloth/Qwen3.5-2B-GGUF', file: 'Qwen3.5-2B-Q4_K_M.gguf', size: 1280835840, sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223', minRam: 4.5, speed: 'good', about: 'The best balance on most phones: clearly smarter than 0.8B and still quick. 201 languages.' },
  { id: 'qwen3.5-4b', name: 'Qwen3.5 4B', family: 'qwen3.5', repo: 'ggml-org/Qwen3.5-4B-GGUF', file: 'Qwen3.5-4B-Q4_K_M.gguf', size: 3032091584, sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14', minRam: 7, speed: 'slower', about: 'Smartest of the Qwen models here (close to much larger models on reasoning). Slower; best on phones with 8 GB RAM or more.' },
  { id: 'gemma-4-e2b', name: 'Gemma 4 E2B', family: 'gemma', repo: 'ggml-org/gemma-4-E2B-it-GGUF', file: 'gemma-4-E2B-it-Q4_0.gguf', size: 2841481184, sha256: '8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52', minRam: 7, speed: 'good', about: "Google's model made for phones: fast for its quality, strong in many languages." },
  { id: 'gemma-4-e4b', name: 'Gemma 4 E4B', family: 'gemma', repo: 'ggml-org/gemma-4-E4B-it-GGUF', file: 'gemma-4-E4B-it-Q4_0.gguf', size: 4590807392, sha256: 'a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2', minRam: 11, speed: 'slower', about: "Google's larger phone model: the best quality here, for phones with 12 GB RAM or more." },
];
export const urlOf = (m) => globalThis.OLLMNative ? `https://appassets.androidplatform.net/models/${m.file}` : `https://huggingface.co/${m.repo}/resolve/main/${m.file}`;

// The recommendation follows the phone's real RAM (Android reports a little less than the box says).
export function recommend(totalBytes, available = null, low = false, space = Infinity) {
  const gb = totalBytes / 2 ** 30;
  const free = available == null ? gb : available / 2 ** 30;
  const room = id => MODELS.find(m => m.id === id).size * 1.1 <= space;
  if (!low && gb >= 11 && free >= 5 && room('qwen3.5-4b')) return 'qwen3.5-4b';
  if (!low && gb >= 4.5 && free >= 2.2 && room('qwen3.5-2b')) return 'qwen3.5-2b';
  return 'qwen3.5-0.8b';
}
export const fits = (m, totalBytes) => totalBytes / 2 ** 30 >= m.minRam;

// Sampling the model makers recommend (Qwen3.5: presence penalty against repetition; Gemma: top-k 64).
export function sampling(m, think) {
  if (m.family === 'gemma') return { temp: 1.0, top_p: 0.95, top_k: 64, min_p: 0 };
  return think ? { temp: 1.0, top_p: 0.95, top_k: 20, min_p: 0, penalty_present: 1.5 } : { temp: 0.7, top_p: 0.8, top_k: 20, min_p: 0, penalty_present: 1.5 };
}
