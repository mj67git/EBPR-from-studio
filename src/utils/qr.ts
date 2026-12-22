import qrcode from 'qrcode-generator';

const ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]*$/;

/**
 * SVG markup of a QR code (error correction M). Uses the compact alphanumeric mode when the
 * text allows it, so page codes stay small enough for the header corner.
 */
export function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text, ALPHANUMERIC.test(text) ? 'Alphanumeric' : 'Byte');
  qr.make();
  return qr.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}
