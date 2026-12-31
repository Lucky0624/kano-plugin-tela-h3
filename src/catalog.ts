export interface CatalogAsset {
  name: string
  dir: string
  size: number
  sha: string
  url: string
}

export const catalog: CatalogAsset[] = [
  {
    name: 'minimax_h3_latent_upscaler_3d_v1_bf16.safetensors',
    dir: 'latent_upscale_models',
    size: 690592992,
    sha: '4f57821f5837f32f7142b67d815606dbd7550f194e5c769f7d6c3f83b146a5e6',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/latent_upscale_models/minimax_h3_latent_upscaler_3d_v1_bf16.safetensors',
  },
  {
    name: 'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
    dir: 'loras',
    size: 1956193000,
    sha: '2339acdf19bfe123f46b971ea35d367a84adb85de43627e1eceafa5a5b2b111e',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/loras/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
  },
  {
    name: 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
    dir: 'text_encoders',
    size: 27141342152,
    sha: 'bc2ced0fbea64757fa9acddccfc0b3f4819d1dcf1da6c124d690d368be283923',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
  },
  {
    name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    dir: 'text_encoders',
    size: 15687142551,
    sha: '35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
  },
  {
    name: 'minimax_h3_audio_vae_fp32.safetensors',
    dir: 'vae',
    size: 605254808,
    sha: '8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae/minimax_h3_audio_vae_fp32.safetensors',
  },
  {
    name: 'minimax_h3_video_vae_fp16.safetensors',
    dir: 'vae',
    size: 5207808496,
    sha: '7c1f131492e7eddacaac9069a61b81bdd39de5cc96561e677c5eab1cdce5e522',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae/minimax_h3_video_vae_fp16.safetensors',
  },
  {
    name: 'Minimax-h3_SingularityV3_x_10ErosMaxRaw_ref2va_TurboFusion8s_pruned_int8_convrot.safetensors',
    dir: 'diffusion_models',
    size: 21054892728,
    sha: '2299f7312f8e639581881c02a4579d3a1270f1540dacb264a4a39dd2e33f7d0e',
    url: 'https://huggingface.co/OliviaRossi/Minimax-H3-SingularityV3-x-10ErosMax-Ref2VA/resolve/b1ffe8934a645a78b09271f6082681fd0544c2c7/Minimax-h3_SingularityV3_x_10ErosMaxRaw_ref2va_TurboFusion8s_pruned_int8_convrot.safetensors',
  },
  {
    name: 'minimax-h3-ref2va-int4.safetensors',
    dir: 'diffusion_models',
    size: 11773627872,
    sha: 'f058e417066074ff6d523c7ccfc839a5766b7721a78629d539b4881b71acff17',
    url: 'https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/8d84e5ea06fcb341efb78478c2f5a947452f34d9/dit/minimax-h3-ref2va-int4.safetensors',
  },
  {
    name: 'qwen3vl_32b_minimax_h3_int4.safetensors',
    dir: 'text_encoders',
    size: 14725124160,
    sha: '55aa13b2a012ca32f09f1c898e93f66344f3b897559068d11733dabff6ac0a6b',
    url: 'https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors',
  },
  {
    name: 'minimax_h3_video_vae_int8_convrot.safetensors',
    dir: 'vae',
    size: 2811065184,
    sha: '52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e',
    url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors',
  },
]
