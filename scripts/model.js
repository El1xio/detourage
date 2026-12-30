// Le modèle de détourage : téléchargé une seule fois, puis gardé dans le stockage du navigateur (IndexedDB).
// Utilisé par la page (installation) et par worker.js (lecture).

// Version figée : le fichier ne peut pas changer sans que l'empreinte ci-dessous change aussi.
const URL_MODEL = "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx";
const SIZE = 114538221;
const SHA256 = "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402";
const DB = "detourage", STORE = "models";

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function withStore(mode, action) {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await done(open);
  try {
    const transaction = db.transaction(STORE, mode);
    const finished = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
    const [result] = await Promise.all([done(action(transaction.objectStore(STORE))), finished]);
    return result;
  } finally { db.close(); }
}

export const hasModel = async () => (await withStore("readonly", store => store.count(SHA256))) > 0;
export const readModel = () => withStore("readonly", store => store.get(SHA256));

export async function downloadModel(onProgress) {
  const response = await fetch(URL_MODEL);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const chunks = [];
  let received = 0;
  for (const reader = response.body.getReader(); ;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(value);
    received += value.length;
    onProgress(Math.min(1, received / SIZE));
  }
  const model = new Blob(chunks);
  if (model.size !== SIZE) throw new Error(`Taille inattendue : ${model.size}`);
  if (globalThis.crypto?.subtle) {   // absent quand Foundry est ouvert en http hors de localhost
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await model.arrayBuffer()));
    if (Array.from(hash, b => b.toString(16).padStart(2, "0")).join("") !== SHA256) throw new Error("Empreinte inattendue");
  }
  await navigator.storage?.persist?.().catch(() => false);   // évite que le navigateur l'efface pour faire de la place
  await withStore("readwrite", store => store.put(model, SHA256));
}
