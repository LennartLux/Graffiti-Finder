/** Verkleinert ein Kamerabild, damit der Speicher auf dem Handy nicht vollläuft. */
export async function shrinkPhoto(file: Blob, max = 1800): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Dieses Bildformat kann nicht gelesen werden.');
  }
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((ok, fail) =>
    canvas.toBlob(
      (b) => (b ? ok(b) : fail(new Error('Das Foto konnte nicht gespeichert werden.'))),
      'image/jpeg',
      0.85,
    ),
  );
}
