# 航海 (大海賊の航海日誌) の絵の残り

航海 (54.1〜) は 63.1 で廃止した。盤・背景・物語の絵 (bg-*・board・sq-*・coin・parrot・mob・hatsu) は消し、
ほかのゲームが使っている絵だけをここに残している。消した絵とその作り方は、63.0 より前の git の履歴にある。

| ファイル | 使っているところ |
|---|---|
| face-smile.webp / face-laugh.webp / face-surprise.webp / face-angry.webp / face-sad.webp | 指名手配の絵柄 (ハクの表情。assets/js/game-wanted.js) |
| chun.webp | 宝探しの「チュン」(どのお宝の球でもよい札。assets/js/game-slot.js の haku) |

元の画像は assets/img/src/original/voyage/ (face-*.png・chun.png) と assets/img/src/voyage/original-chun.jpeg にある (Hosting では配らない)。
assets/img/src/voyage/captain.png はハク (公式キャラの船長) の全身で、どこにも使っていない予備として残している。
差し替えるときは元の画像から WebP を作り、ファイル名を変える (画像は7日キャッシュ)。
