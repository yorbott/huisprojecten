// Typen voor de QR-code-generator (Kazuhiko Arase, MIT) uit het pakket qrcode-terminal.
declare module 'qrcode-terminal/vendor/QRCode/index.js' {
  export default class QRCode {
    constructor(typeNumber: number, errorCorrectLevel: number);
    addData(data: string): void;
    make(): void;
    getModuleCount(): number;
    isDark(row: number, col: number): boolean;
  }
}
declare module 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js' {
  const level: { L: number; M: number; Q: number; H: number };
  export default level;
}
