// 英会話のレッスン台本 (functions/english-lessons.js) を、画面から読める assets/js/english-lessons.js へそのまま写す (Hosting の predeploy)。
//   レッスン動画の台本と「どのレッスンを最後まで見たか」の判定は同じものを使うので、元はサーバーの1つだけにしておく。
//   テストと試験の問題 (functions/english-bank.js) は答えが入っているので写さない。
//   写したファイルは Git に入れない (.gitignore)。手元で english.html を開くときは、先に node tools/copy-english-lessons.mjs を走らせる。
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
copyFileSync(resolve(root, 'functions/english-lessons.js'), resolve(root, 'assets/js/english-lessons.js'));
console.log('✅ functions/english-lessons.js を assets/js/english-lessons.js へ写しました');
