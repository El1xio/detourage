export const ID = "detourage";
export const L = (key, data) => (data ? game.i18n.format(`DETOURAGE.${key}`, data) : game.i18n.localize(`DETOURAGE.${key}`));
export const fail = code => Object.assign(new Error(L(`Error.${code}`)), { detourage: code });
