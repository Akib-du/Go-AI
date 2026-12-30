import {initLlama} from 'llama.rn';
import RNFS from 'react-native-fs';

export type InferenceSettings = {
  contextSize: number;
  gpuLayers: number;
  temperature: number;
  maxTokens: number;
};
export type ModelInfo = {name: string; path: string; size?: number};
type LlamaContext = Awaited<ReturnType<typeof initLlama>>;
let activeContext: LlamaContext | null = null;
let activePath = '';

export async function loadLocalModel(path: string, settings: InferenceSettings) {
  const normalized = path.startsWith('file://') ? path : 'file://' + path;
  if (activeContext && activePath === normalized) return;
  if (activeContext) await unloadLocalModel();
  const filePath = normalized.replace(/^file:\/\//, '');
  if (!(await RNFS.exists(filePath))) throw new Error('The selected GGUF file is not available in app storage.');
  activeContext = await initLlama({
    model: normalized,
    n_ctx: Math.max(512, Math.min(settings.contextSize, 32768)),
    n_gpu_layers: Math.max(0, settings.gpuLayers),
    use_mlock: false,
  });
  activePath = normalized;
}
export async function generateLocalReply(
  messages: Array<{role: 'system' | 'user' | 'assistant'; content: string}>,
  settings: InferenceSettings,
  onToken?: (token: string) => void,
) {
  if (!activeContext) throw new Error('Import and load a GGUF model first.');
  const result = await activeContext.completion(
    {
      messages,
      n_predict: Math.max(32, Math.min(settings.maxTokens, 4096)),
      temperature: Math.max(0, Math.min(settings.temperature, 2)),
      stop: ['</s>', '<|eot_id|>', '<|im_end|>'],
    },
    data => { if (data.token) onToken?.(data.token); },
  );
  return result.text;
}
export async function unloadLocalModel() {
  if (activeContext) {
    await activeContext.release();
    activeContext = null;
    activePath = '';
  }
}
export function isModelLoaded() { return activeContext !== null; }
