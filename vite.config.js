// Vite の設定ファイル
// base: './' にしておくと、GitHub Pages などどこに置いても画像やJSの読み込みパスが壊れない
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5173,
  },
});
