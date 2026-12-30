# Composants tiers

- `ort.webgpu.bundle.min.mjs`, `ort-wasm-simd-threaded.asyncify.wasm` : [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1, licence MIT (`LICENSE-onnxruntime.txt`).
- `birefnet-lite-graph.onnx.gz` : structure du modèle [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) (licence MIT), simplifiée par `tools/build-graph.py`. Les poids sont téléchargés depuis [onnx-community/BiRefNet_lite-ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX).
- `scripts/foreground.js` est adapté de [PyMatting](https://github.com/pymatting/pymatting) (licence MIT).
