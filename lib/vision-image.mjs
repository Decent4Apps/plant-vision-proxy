// Parse once, before calling either provider. Validate the encoding only,
// not the image bytes. Keep legacy bare Base64 inputs as JPEG.
function isBase64(data) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  // Missing padding is valid for two or three final characters. If
  // padding is present, it must complete a group of four.
  return data.endsWith("=") ? data.length % 4 === 0 : data.length % 4 !== 1;
}

export function prepareVisionImage(value) {
  if (typeof value !== "string") return null;
  const image = value.trim();
  if (/^https?:\/\//i.test(image)) {
    let path;
    try { path = new URL(image).pathname; } catch { return null; }
    const ext = /\.(png|webp|gif)$/i.exec(path);
    const mimeType = ext ? "image/" + ext[1].toLowerCase() : "image/jpeg";
    return { image, part: { fileData: { mimeType, fileUri: image } } };
  }

  let mimeType = "image/jpeg";
  let data = image;
  if (/^data:/i.test(image)) {
    const comma = image.indexOf(",");
    if (comma < 0) return null;
    const header = /^data:(image\/(?:png|jpeg|webp|gif))(?:;[^;,=\s]+=[^;,]+)*;base64$/i.exec(image.slice(0, comma));
    if (!header) return null;
    mimeType = header[1].toLowerCase();
    data = image.slice(comma + 1);
  }
  if (!isBase64(data)) return null;
  return { image, part: { inlineData: { mimeType, data } } };
}
