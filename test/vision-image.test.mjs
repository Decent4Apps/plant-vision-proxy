import test from "node:test";
import assert from "node:assert/strict";
import { prepareVisionImage } from "../lib/vision-image.mjs";

test("supported inline formats retain their MIME type and payload", () => {
  for (const format of ["png", "jpeg", "webp", "gif"]) {
    const image = "DATA:IMAGE/" + format.toUpperCase() + ";charset=utf-8;BASE64,QUJDRA==";
    assert.deepEqual(prepareVisionImage(" " + image + " "), {
      image,
      part: { inlineData: { mimeType: "image/" + format, data: "QUJDRA==" } }
    });
  }
});

test("preserve bare Base64 as JPEG including omitted padding", () => {
  for (const data of ["QUJD", "QQ", "QUI", "QQ==", "QUI="]) {
    assert.deepEqual(prepareVisionImage(data).part.inlineData, { mimeType: "image/jpeg", data });
  }
});

test("infer remote file type from the path without changing the signed URL", () => {
  for (const [image, type] of [
    ["HTTPS://example.invalid/a.PNG?token=a.jpg#b.gif", "png"],
    ["https://example.invalid/a.webp#b.png", "webp"],
    ["http://example.invalid/a.GIF", "gif"],
    ["https://example.invalid/a?download=.png", "jpeg"],
    ["https://example.png", "jpeg"]
  ]) {
    assert.deepEqual(prepareVisionImage(image), {
      image,
      part: { fileData: { mimeType: "image/" + type, fileUri: image } }
    });
  }
});

test("discard malformed inline images before provider selection", () => {
  for (const value of [
    null, {}, true, "", "  ", "https://", "bad input", "data:image/png,QUJD",
    " data:image/tiff;base64,QQ==", "data:image/png;base64;base64,QQ==",
    ...["", "A", "AA=", "AAA==", "AAAAA", "AA*A", "AA=A", "AA==,BB=="].map(
      data => "data:image/png;base64," + data
    )
  ]) {
    assert.equal(prepareVisionImage(value), null, String(value));
  }
});

test("handle a large synthetic image below the request size limit", () => {
  const data = "QUJD".repeat(1_900_000);
  assert.equal(prepareVisionImage("data:image/png;base64," + data).part.inlineData.data, data);
});
