import { isRoomPhoto } from './roomPhoto';

const SIDE = 240;

/**
 * Cuts the middle square out of a photo and makes it small. The new picture also no longer says
 * where the photo was taken.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = SIDE;
    canvas.height = SIDE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw pictures.');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIDE, SIDE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side,
      0, 0, SIDE, SIDE
    );
    const photo = canvas.toDataURL('image/jpeg', 0.8);
    if (!photo || !isRoomPhoto(photo)) throw new Error('The picture could not be used.');
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
