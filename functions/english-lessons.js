// 英会話 (63.0〜) のレッスン (30〜60秒の動画) の台本と、再生の長さの見積もり。
//   元はこのファイルだけで、Hosting の predeploy (tools/copy-english-lessons.mjs) が assets/js/english-lessons.js へそのまま写す。
//   画面 (assets/js/english-player.js) はこの台本から動画を組み立て、音声は端末の読み上げ (Web Speech API) で出す。
//   サーバー (english.js) は見込みの長さから「最後まで見た」とみなせる最短の時間を決める。
//   台本の形: lines は会話 (s: 話す人 0/1、key: 覚えたい言い回し、fx: 演出 surprise/laugh/rush/sad/ring/cheer)、
//   phrases は最後のまとめ (3つ)、yourTurn は自分で言ってみる課題 (ja: お題、en: 言い方の例)。

/** 再生の段取りの長さ (ミリ秒)。画面の再生とサーバーの見積もりで同じ値を使う */
export const ENGLISH_LESSON_TIMING = {
  introMs: 2600,        // タイトル
  setupMs: 2600,        // 場面の説明
  lineGapMs: 250,       // せりふの間
  keyHoldMs: 600,       // 覚えたい言い回しのあとに止める
  recapIntroMs: 800,   // まとめの見出し
  phraseHoldMs: 600,   // まとめの1つごとに止める
  thinkMs: 3500,        // 自分で言ってみる時間
  yourTurnHoldMs: 900, // 言い方の例のあと
  outroMs: 1500         // 終わり
};

/** 帯 (0〜9) ごとの読み上げの速さ。上の帯ほど速い */
export function englishSpeechRate(band) {
  return Math.round((0.9 + Math.max(0, Math.min(9, band)) * 0.025) * 100) / 100;
}

export function englishWordCount(text) {
  return String(text || '').replace(/~/g, ' ').split(/\s+/).filter(Boolean).length;
}

/** 1つの文を読み上げる長さの見込み (1倍速で毎秒 2.9語。端末の読み上げはふつうこれより少し速い) */
export function englishSpeechMs(text, rate = 1) {
  return Math.round((englishWordCount(text) / (2.9 * rate)) * 1000) + 250;
}

/** レッスン1本の長さの見込み (speed は画面の再生速度) */
export function englishLessonEstimateMs(lesson, speed = 1) {
  const timing = ENGLISH_LESSON_TIMING;
  const rate = englishSpeechRate(lesson.band) * speed;
  let ms = timing.introMs + timing.setupMs + timing.recapIntroMs + timing.thinkMs + timing.yourTurnHoldMs + timing.outroMs;
  lesson.lines.forEach(line => {
    ms += englishSpeechMs(line.en, rate) + timing.lineGapMs + (line.key ? timing.keyHoldMs : 0);
  });
  lesson.phrases.forEach(phrase => {
    ms += englishSpeechMs(phrase.en, rate) + timing.phraseHoldMs;
  });
  ms += englishSpeechMs(lesson.yourTurn.en, rate);
  return ms;
}

export const ENGLISH_LESSONS = [
  {"id":"b0-close-enough","band":0,"scene":"cafe","title":"Close Enough","titleJa":"名前、ちがうけど","situation":"朝のカフェ。急いでいるのでコーヒーを持ち帰りたい。","cast":[{"name":"Barista","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi! What can I get you?","ja":"いらっしゃいませ！ご注文は？"},
      {"s":1,"en":"A small coffee, please.","ja":"Sサイズのコーヒーをください。","key":true},
      {"s":0,"en":"Sure. For here or to go?","ja":"かしこまりました。店内ですか、お持ち帰りですか？"},
      {"s":1,"en":"To go, please. I'm in a hurry.","ja":"持ち帰りで。急いでるんです。","key":true,"fx":"rush"},
      {"s":0,"en":"Got it. Can I get a name?","ja":"了解です。お名前は？"},
      {"s":1,"en":"It's Kaito.","ja":"カイトです。"},
      {"s":0,"en":"Small coffee for... Kite-oh?","ja":"Sコーヒーの…カイト・オーさん？","fx":"surprise"},
      {"s":1,"en":"Ha! Close enough. Thanks!","ja":"はは！まあ近いです。どうも！","key":true,"fx":"laugh"},
      {"s":0,"en":"Oops, sorry! Have a good one!","ja":"あっ、ごめんなさい！良い一日を！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"A small ~, please.","ja":"Sサイズの〜をください。","note":"サイズ＋品名＋please だけで十分通じる。"},
      {"en":"To go, please.","ja":"持ち帰りで。","note":"店内で飲むなら For here, please. と言う。"},
      {"en":"Close enough.","ja":"だいたい合ってる。","note":"名前を間違えられても笑って流せる一言。"}
    ],
    "yourTurn": {"ja":"ブラック（ミルク・砂糖なし）でと伝えよう","en":"Just black, please."}
  },
  {"id":"b0-right-behind-you","band":0,"scene":"station","title":"Right Behind You","titleJa":"3番線はどこ？","situation":"駅で迷子。乗りたい電車の発車時刻が迫っている。","cast":[{"name":"Staff","role":"駅員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. Where's Platform 3?","ja":"すみません。3番線はどこですか？","key":true},
      {"s":0,"en":"Platform 3? Just turn around.","ja":"3番線？振り返ってごらん。"},
      {"s":1,"en":"Sorry, what?","ja":"えっ、何て？","key":true},
      {"s":0,"en":"It's right behind you!","ja":"すぐ後ろですよ！","fx":"laugh"},
      {"s":1,"en":"Oh! There it is. Thank you!","ja":"わっ！ほんとだ。ありがとう！","fx":"surprise"},
      {"s":0,"en":"Hurry. Your train leaves in one minute.","ja":"急いで。あと1分で発車しますよ。","fx":"rush"},
      {"s":1,"en":"One minute? Oh no!","ja":"1分？やばい！","fx":"rush"},
      {"s":0,"en":"Run! You can make it!","ja":"走って！間に合うよ！","fx":"cheer"},
      {"s":1,"en":"Thanks so much! Bye!","ja":"本当にありがとう！じゃあ！","key":true}
    ],
    "phrases": [
      {"en":"Excuse me. Where's ~?","ja":"すみません、〜はどこですか？","note":"道を聞く時はまず Excuse me. で声かけ。"},
      {"en":"Sorry, what?","ja":"えっ、何て？","note":"聞き取れなかった時の気軽な聞き返し。"},
      {"en":"Thanks so much!","ja":"本当にありがとう！","note":"Thank you より気持ちがこもった言い方。"}
    ],
    "yourTurn": {"ja":"この電車が空港に行くか聞いてみよう","en":"Does this train go to the airport?"}
  },
  {"id":"b0-free-upgrade","band":0,"scene":"hotel","title":"Free Upgrade","titleJa":"まさかの特典","situation":"ホテルに到着。フロントでチェックインする。","cast":[{"name":"Receptionist","role":"フロント係","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hi there! Checking in?","ja":"こんにちは！チェックインですか？"},
      {"s":1,"en":"Yes. I have a reservation.","ja":"はい。予約しています。","key":true},
      {"s":0,"en":"Great. What's the name?","ja":"ありがとうございます。お名前は？"},
      {"s":1,"en":"Sato. Yuki Sato.","ja":"佐藤です。佐藤ユキ。"},
      {"s":0,"en":"Hmm... one moment, please.","ja":"うーん…少々お待ちください。"},
      {"s":1,"en":"Is there a problem?","ja":"何か問題でも？","key":true},
      {"s":0,"en":"Nope! You got a free upgrade!","ja":"いいえ！無料でアップグレードです！","fx":"surprise"},
      {"s":1,"en":"Wait, really? Awesome!","ja":"えっ、本当？最高！","key":true,"fx":"cheer"},
      {"s":0,"en":"Here's your key. Enjoy your stay!","ja":"こちらが鍵です。ごゆっくり！"},
      {"s":1,"en":"Thank you so much!","ja":"本当にありがとう！"}
    ],
    "phrases": [
      {"en":"I have a reservation.","ja":"予約しています。","note":"チェックインの第一声。続けて名前を言おう。"},
      {"en":"Is there a problem?","ja":"何か問題ですか？","note":"相手が困った顔をした時にすぐ使える。"},
      {"en":"Really? Awesome!","ja":"本当？最高！","note":"うれしい驚きを伝える定番リアクション。"}
    ],
    "yourTurn": {"ja":"朝食は何時か聞いてみよう","en":"What time is breakfast?"}
  },
  {"id":"b0-square-not-station","band":0,"scene":"taxi","title":"Square, Not Station","titleJa":"行き先ちがい！","situation":"タクシーで行き先を伝えたら、聞き間違えられた。","cast":[{"name":"Driver","role":"運転手","voice":"m"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi there. Where to?","ja":"どうも。どちらまで？"},
      {"s":1,"en":"Union Square, please.","ja":"ユニオン・スクエアまでお願いします。","key":true},
      {"s":0,"en":"Union Station. Got it.","ja":"ユニオン駅ですね。了解。"},
      {"s":1,"en":"No, no! Union Square!","ja":"ちがう、ちがう！ユニオン・スクエア！","fx":"surprise"},
      {"s":0,"en":"Oh! Square. Sorry about that.","ja":"あっ！スクエアね。失礼しました。","fx":"laugh"},
      {"s":1,"en":"No worries.","ja":"大丈夫ですよ。","key":true},
      {"s":0,"en":"Are you in a hurry?","ja":"お急ぎですか？"},
      {"s":1,"en":"A little. How long will it take?","ja":"少し。どのくらいかかりますか？","key":true},
      {"s":0,"en":"About ten minutes. Hold on tight!","ja":"10分くらい。しっかりつかまって！","fx":"rush"},
      {"s":1,"en":"Whoa! Okay!","ja":"うわっ！はい！","fx":"surprise"}
    ],
    "phrases": [
      {"en":"~, please.","ja":"〜までお願いします。","note":"タクシーは行き先＋please だけで通じる。"},
      {"en":"No worries.","ja":"気にしないで。","note":"謝られた時の軽い返し。No problem. と同じ。"},
      {"en":"How long will it take?","ja":"どのくらいかかりますか？","note":"所要時間を聞くときの万能フレーズ。"}
    ],
    "yourTurn": {"ja":"エアコンをつけてほしいと頼もう","en":"Could you turn on the AC?"}
  },
  {"id":"b0-seat-taken","band":0,"scene":"campus","title":"Is This Seat Taken?","titleJa":"となりの席の人","situation":"大学の初日。教室の空いている席に座りたい。","cast":[{"name":"Alex","role":"となりの人","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hi. Is this seat taken?","ja":"こんにちは。この席、空いてますか？","key":true},
      {"s":0,"en":"Nope. Go ahead.","ja":"空いてるよ。どうぞ。"},
      {"s":1,"en":"Thanks! I'm Ren. Nice to meet you.","ja":"ありがとう！レンです。はじめまして。","key":true},
      {"s":0,"en":"Nice to meet you, Ren. I'm Alex.","ja":"はじめまして、レン。アレックスよ。"},
      {"s":1,"en":"Is this your first class too?","ja":"君もこれが最初の授業？"},
      {"s":0,"en":"Kind of. It's my first day.","ja":"まあね。今日が初日なの。"},
      {"s":1,"en":"Me too! I'm so nervous.","ja":"僕も！すごく緊張してる。"},
      {"s":0,"en":"Ha, me too. Okay, let's start!","ja":"ふふ、私も。さて、始めましょう！"},
      {"s":1,"en":"Wait... you're the teacher?","ja":"待って…先生なの？","key":true,"fx":"surprise"},
      {"s":0,"en":"Surprise! Welcome to English 101.","ja":"サプライズ！英語101へようこそ。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Is this seat taken?","ja":"この席、空いてますか？","note":"空席確認の定番。Is anyone sitting here? も可。"},
      {"en":"Nice to meet you.","ja":"はじめまして。","note":"返すときは Nice to meet you too."},
      {"en":"Wait... you're ~?","ja":"待って…あなたが〜？","note":"驚いて確かめる言い方。語尾を上げて言う。"}
    ],
    "yourTurn": {"ja":"アレックス先生にどこ出身か聞いてみよう","en":"So, where are you from?"}
  },
  {"id":"b0-table-for-one","band":0,"scene":"restaurant","title":"Table for... One?","titleJa":"二人の予定が…","situation":"レストランに到着。友達と二人で食事の予定。","cast":[{"name":"Host","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi there! How many?","ja":"いらっしゃいませ！何名様ですか？"},
      {"s":1,"en":"Table for two, please.","ja":"二人でお願いします。","key":true},
      {"s":0,"en":"Sure. Is your friend here yet?","ja":"かしこまりました。お連れ様はもう来てますか？"},
      {"s":1,"en":"Not yet... Oh, a text.","ja":"まだです…あ、メッセージだ。","fx":"ring"},
      {"s":0,"en":"Everything okay?","ja":"大丈夫ですか？"},
      {"s":1,"en":"She can't come. Just one, then.","ja":"来られないって。じゃあ一人で。","key":true,"fx":"sad"},
      {"s":0,"en":"Aw, sorry. Here's a menu.","ja":"あら、残念。こちらメニューです。"},
      {"s":1,"en":"Thanks. Can I have some water?","ja":"どうも。お水をもらえますか？","key":true},
      {"s":0,"en":"Of course. And dessert's on the house!","ja":"もちろん。それとデザートはサービスです！","fx":"cheer"},
      {"s":1,"en":"Really? Best night ever!","ja":"本当に？最高の夜だ！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Table for ~, please.","ja":"〜名でお願いします。","note":"入店時の定番。Two, please. だけでもOK。"},
      {"en":"Just one, then.","ja":"じゃあ一人で。","note":"予定が変わった時の「じゃあ〜で」。"},
      {"en":"Can I have some ~?","ja":"〜をもらえますか？","note":"水でも紙ナプキンでも頼める万能フレーズ。"}
    ],
    "yourTurn": {"ja":"窓側の席に座れるか聞いてみよう","en":"Can I sit by the window?"}
  },
  {"id":"b0-one-percent","band":0,"scene":"shop","title":"One Percent Left","titleJa":"電池残り1％","situation":"コンビニのレジ。スマホで払いたいけど電池が…","cast":[{"name":"Cashier","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi. Do you need a bag?","ja":"こんにちは。袋はいりますか？"},
      {"s":1,"en":"No, thanks.","ja":"いえ、大丈夫です。","key":true},
      {"s":0,"en":"Okay. That's six fifty.","ja":"はい。6ドル50セントです。"},
      {"s":1,"en":"Can I pay with my phone?","ja":"スマホで払えますか？","key":true},
      {"s":0,"en":"Sure. Just tap here.","ja":"はい。ここにかざしてください。"},
      {"s":1,"en":"Oh no. One percent battery!","ja":"やばい。電池が1％！","fx":"surprise"},
      {"s":0,"en":"Quick! Tap it now!","ja":"急いで！今かざして！","fx":"rush"},
      {"s":1,"en":"Okay... Did it work?","ja":"はい…できました？","key":true,"fx":"rush"},
      {"s":0,"en":"Yes! You're all set.","ja":"できた！お会計完了です。","fx":"cheer"},
      {"s":1,"en":"Phew! And... now it's dead.","ja":"ふう！で…今、電池切れた。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"No, thanks.","ja":"いえ、けっこうです。","note":"断るときも thanks を添えると感じがいい。"},
      {"en":"Can I pay with ~?","ja":"〜で払えますか？","note":"my card や cash に変えて使える。"},
      {"en":"Did it work?","ja":"うまくいった？","note":"支払いや操作が通ったか確認する一言。"}
    ],
    "yourTurn": {"ja":"レシートをもらえるか聞いてみよう","en":"Can I get a receipt?"}
  },
  {"id":"b0-say-cheese","band":0,"scene":"street","title":"Say Cheese!","titleJa":"写真お願いします","situation":"観光地で一人旅。誰かに写真を撮ってもらいたい。","cast":[{"name":"Stranger","role":"通行人","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. Can you take a picture?","ja":"すみません。写真を撮ってもらえますか？","key":true},
      {"s":0,"en":"Sure! Just press here?","ja":"いいですよ！ここを押せばいい？"},
      {"s":1,"en":"Yes. With the tower, please.","ja":"はい。タワーも入れてください。","key":true},
      {"s":0,"en":"Okay. Say cheese!","ja":"オッケー。はい、チーズ！"},
      {"s":1,"en":"Cheese!","ja":"チーズ！"},
      {"s":0,"en":"Hmm... wait. My finger's in it.","ja":"うーん…待って。指が写ってる。","fx":"laugh"},
      {"s":1,"en":"Ha! One more, please?","ja":"はは！もう一枚お願いできます？","key":true,"fx":"laugh"},
      {"s":0,"en":"Sure. Three, two, one!","ja":"もちろん。3、2、1！","fx":"rush"},
      {"s":0,"en":"Perfect. You look great!","ja":"完璧。いい感じ！","fx":"cheer"},
      {"s":1,"en":"Thank you so much!","ja":"本当にありがとう！"}
    ],
    "phrases": [
      {"en":"Can you take a picture?","ja":"写真を撮ってもらえますか？","note":"Could you ~? にするとさらに丁寧。"},
      {"en":"With the ~, please.","ja":"〜も入れてください。","note":"背景に入れたい物を伝えるときに。"},
      {"en":"One more, please?","ja":"もう一枚お願い。","note":"写真でも注文でも「もう一つ」に使える。"}
    ],
    "yourTurn": {"ja":"お礼に相手の写真も撮りましょうかと聞こう","en":"Do you want me to take one of you?"}
  },
  {"id":"b0-game-night-headache","band":0,"scene":"clinic","title":"Doctor's Orders","titleJa":"頭が痛い","situation":"朝から頭が痛い。大学近くのクリニックへ。","cast":[{"name":"Doctor","role":"医者","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi. What's wrong today?","ja":"こんにちは。今日はどうしました？"},
      {"s":1,"en":"I have a headache.","ja":"頭が痛いんです。","key":true},
      {"s":0,"en":"I see. Since when?","ja":"なるほど。いつからですか？"},
      {"s":1,"en":"Since this morning.","ja":"今朝からです。","key":true},
      {"s":0,"en":"Any fever?","ja":"熱はありますか？"},
      {"s":1,"en":"I don't think so.","ja":"ないと思います。","key":true},
      {"s":0,"en":"Did you sleep last night?","ja":"昨夜は寝ましたか？"},
      {"s":1,"en":"Not really. I played games all night.","ja":"あんまり。一晩中ゲームしてました。","fx":"laugh"},
      {"s":0,"en":"All night? Then your medicine is sleep!","ja":"一晩中？じゃあ薬は「睡眠」です！","fx":"surprise"},
      {"s":1,"en":"Ha! Okay, doctor. Good night!","ja":"はは！了解、先生。おやすみなさい！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I have a headache.","ja":"頭が痛いです。","note":"a stomachache, a sore throat にも置き換えOK。"},
      {"en":"Since this morning.","ja":"今朝からです。","note":"Since＋時点で「〜から」。since yesterday など。"},
      {"en":"I don't think so.","ja":"たぶん違うと思います。","note":"No. より柔らかい。はっきりしない時の返事。"}
    ],
    "yourTurn": {"ja":"のどが痛くて、せきも出ると伝えよう","en":"I have a sore throat and a cough."}
  },
  {"id":"b0-meet-max","band":0,"scene":"home","title":"Meet Max","titleJa":"ホームステイ初日","situation":"ホームステイ先に到着。家族と初めて会う。","cast":[{"name":"Linda","role":"ホストマザー","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"You made it! Welcome!","ja":"着いたのね！ようこそ！","fx":"cheer"},
      {"s":1,"en":"Hi! Nice to meet you.","ja":"こんにちは！はじめまして。","key":true},
      {"s":0,"en":"I'm Linda. Come on in!","ja":"リンダよ。さあ入って！"},
      {"s":1,"en":"Thank you for having me.","ja":"お世話になります。","key":true},
      {"s":0,"en":"Of course! Shoes off here, okay?","ja":"どういたしまして！靴はここで脱いでね。"},
      {"s":1,"en":"Sure. Where can I put my bag?","ja":"はい。カバンはどこに置けばいいですか？","key":true},
      {"s":0,"en":"Upstairs. Oh, wait... Max, no!","ja":"二階よ。あ、待って…マックス、ダメ！","fx":"rush"},
      {"s":1,"en":"Hey! That dog has my shoe!","ja":"ちょっと！あの犬、ぼくの靴くわえてる！","fx":"surprise"},
      {"s":0,"en":"Sorry! That means he likes you.","ja":"ごめんね！あなたを気に入った証拠よ。","fx":"laugh"},
      {"s":1,"en":"Ha! Nice to meet you too, Max.","ja":"はは！よろしくね、マックス。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Nice to meet you.","ja":"はじめまして。","note":"返すときは Nice to meet you too. と言う。"},
      {"en":"Thank you for having me.","ja":"お世話になります。","note":"泊めてもらう・招かれた時のお礼の定番。"},
      {"en":"Where can I put ~?","ja":"〜はどこに置けばいい？","note":"荷物や上着の置き場所を聞くときに。"}
    ],
    "yourTurn": {"ja":"トイレを借りてもいいか聞こう","en":"Can I use the bathroom?"}
  },
  {"id":"b1-spicy-challenge","band":1,"scene":"restaurant","title":"The Spicy Challenge","titleJa":"激辛チャレンジ","situation":"レストランで注文。店員におすすめを聞いてみる。","cast":[{"name":"Server","role":"店員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hi there! Are you ready to order?","ja":"いらっしゃいませ！ご注文はお決まりですか？"},
      {"s":1,"en":"Almost. What do you recommend?","ja":"だいたい。おすすめは何ですか？","key":true},
      {"s":0,"en":"Our ghost pepper wings. They're famous.","ja":"ゴーストペッパー・ウィングです。名物なんですよ。"},
      {"s":1,"en":"Are they spicy?","ja":"辛いですか？"},
      {"s":0,"en":"Very. Only three people have finished them.","ja":"かなり。完食したのは3人だけです。","fx":"surprise"},
      {"s":1,"en":"Challenge accepted. I'll have the wings!","ja":"受けて立つわ。ウィングにします！","key":true,"fx":"cheer"},
      {"s":0,"en":"Bold move! Anything to drink?","ja":"大胆ですね！お飲み物は？"},
      {"s":1,"en":"Can I get a large glass of milk?","ja":"大きいグラスで牛乳をもらえますか？","key":true,"fx":"laugh"},
      {"s":0,"en":"Smart. I'll bring two.","ja":"賢い。2杯お持ちしますね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"What do you recommend?","ja":"おすすめは何ですか？","note":"迷ったらこれ。店員との会話も広がる。"},
      {"en":"I'll have ~.","ja":"〜にします。","note":"注文を決めた時の定番の言い方。"},
      {"en":"Can I get ~?","ja":"〜をもらえますか？","note":"飲み物の追加にも便利。気軽で丁寧。"}
    ],
    "yourTurn": {"ja":"辛さを控えめにできるか聞いてみよう","en":"Can you make it less spicy?"}
  },
  {"id":"b1-half-off","band":1,"scene":"shop","title":"Half Off?!","titleJa":"値札がない！","situation":"古着屋で気になるジャケット。でも値札がない。","cast":[{"name":"Clerk","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Excuse me. How much is this jacket?","ja":"すみません。このジャケットはいくらですか？","key":true},
      {"s":0,"en":"That one's eighty dollars.","ja":"それは80ドルです。"},
      {"s":1,"en":"Eighty? Hmm, that's a little pricey.","ja":"80？うーん、ちょっと高いな。","key":true},
      {"s":0,"en":"But wait. It's fifty percent off today!","ja":"でも待って。今日は半額なんです！","fx":"surprise"},
      {"s":1,"en":"Seriously? So it's forty?","ja":"マジで？じゃあ40ドル？"},
      {"s":0,"en":"Yep. Do you want to try it on?","ja":"そう。試着してみます？"},
      {"s":1,"en":"Sure. Where's the fitting room?","ja":"はい。試着室はどこですか？","key":true},
      {"s":0,"en":"Right over there. Oh, and it's the last one!","ja":"すぐそこです。あ、それ最後の1着ですよ！","fx":"rush"},
      {"s":1,"en":"Then I'd better hurry!","ja":"じゃあ急がなきゃ！","fx":"rush"}
    ],
    "phrases": [
      {"en":"How much is this ~?","ja":"この〜はいくらですか？","note":"複数なら How much are these? と言う。"},
      {"en":"That's a little pricey.","ja":"ちょっと高いですね。","note":"expensive より柔らかく、日常的。"},
      {"en":"Where's the fitting room?","ja":"試着室はどこですか？","note":"Can I try it on? とセットで覚えよう。"}
    ],
    "yourTurn": {"ja":"もっと小さいサイズがあるか聞いてみよう","en":"Do you have this in a smaller size?"}
  },
  {"id":"b1-follow-me","band":1,"scene":"street","title":"Follow Me","titleJa":"ついてきて","situation":"街で薬局を探している。地元の人に聞いてみる。","cast":[{"name":"Local","role":"地元の人","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. Is there a drugstore around here?","ja":"すみません。この辺に薬局はありますか？","key":true},
      {"s":0,"en":"Yeah. Go straight two blocks, then turn left.","ja":"あるよ。2ブロックまっすぐ行って、左に曲がって。"},
      {"s":1,"en":"Sorry, could you say that again?","ja":"すみません、もう一度言ってもらえますか？","key":true},
      {"s":0,"en":"Two blocks straight. Then left at the bank.","ja":"2ブロックまっすぐ。銀行のところで左。"},
      {"s":1,"en":"Left at the bank. Got it.","ja":"銀行で左ですね。わかりました。"},
      {"s":0,"en":"Actually, I'm going that way. Follow me!","ja":"実は僕もそっちに行くんだ。ついてきて！","fx":"surprise"},
      {"s":1,"en":"Really? That's so nice of you.","ja":"本当に？ご親切にどうも。","key":true},
      {"s":0,"en":"Ha, don't thank me. I need cold medicine too.","ja":"いや、お礼はいいよ。僕も風邪薬が要るんだ。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Is there a ~ around here?","ja":"この辺に〜はありますか？","note":"お店や施設を探す時の万能フレーズ。"},
      {"en":"Could you say that again?","ja":"もう一度言ってもらえますか？","note":"聞き取れなかったら遠慮せず使おう。"},
      {"en":"That's so nice of you.","ja":"ご親切にどうも。","note":"親切にされた時、Thank you に添えて。"}
    ],
    "yourTurn": {"ja":"そこまで歩いて行けるか聞いてみよう","en":"Can I walk there from here?"}
  },
  {"id":"b1-snacks-at-border","band":1,"scene":"airport","title":"Snacks at the Border","titleJa":"入国審査","situation":"空港の入国審査。こわそうな係官の質問に答える。","cast":[{"name":"Officer","role":"入国審査官","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hi. Passport, please.","ja":"こんにちは。パスポートを。"},
      {"s":1,"en":"Here you go.","ja":"はい、どうぞ。","key":true},
      {"s":0,"en":"What's the purpose of your visit?","ja":"渡航の目的は？"},
      {"s":1,"en":"Sightseeing. And I'm visiting a friend.","ja":"観光です。あと友達に会いに。","key":true},
      {"s":0,"en":"How long are you staying?","ja":"滞在期間は？"},
      {"s":1,"en":"About two weeks.","ja":"2週間くらいです。","key":true},
      {"s":0,"en":"Anything in your bag I should know about?","ja":"カバンに申告すべき物は？"},
      {"s":1,"en":"Um... just a lot of Japanese snacks.","ja":"えっと…日本のお菓子がたくさん。","fx":"laugh"},
      {"s":0,"en":"Got any Pocky? Just kidding. Welcome!","ja":"ポッキーある？冗談だよ。ようこそ！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Here you go.","ja":"はい、どうぞ。","note":"物を手渡す時の決まり文句。"},
      {"en":"Sightseeing.","ja":"観光です。","note":"目的は一語でOK。仕事なら Business."},
      {"en":"About ~ weeks.","ja":"〜週間くらいです。","note":"期間は About を付けると自然に答えられる。"}
    ],
    "yourTurn": {"ja":"どこに泊まるか聞かれた。ホテル名を答えよう","en":"I'm staying at the Grand Hotel."}
  },
  {"id":"b1-wrong-person","band":1,"scene":"party","title":"Wrong Person!","titleJa":"人ちがい？","situation":"友達のパーティー。知らない人に親しげに話しかけられた。","cast":[{"name":"Mia","role":"参加者","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hey! Long time no see!","ja":"あっ！久しぶり！","fx":"surprise"},
      {"s":1,"en":"Oh, hi! Um... how are you?","ja":"あ、どうも！えっと…元気？"},
      {"s":0,"en":"Great! How's your brother doing?","ja":"元気！お兄さんは元気にしてる？"},
      {"s":1,"en":"My brother? I don't have a brother.","ja":"兄？兄弟はいないけど。","fx":"surprise"},
      {"s":0,"en":"Wait... you're not Kenji?","ja":"待って…ケンジじゃないの？"},
      {"s":1,"en":"No, I'm Daiki. Nice to meet you.","ja":"いや、ダイキだよ。はじめまして。","key":true},
      {"s":0,"en":"Oh my gosh, I'm so sorry!","ja":"うそ、本当にごめんなさい！","fx":"laugh"},
      {"s":1,"en":"It's okay. Happens all the time.","ja":"大丈夫。よくあることだよ。","key":true},
      {"s":0,"en":"Well, I'm Mia. Want a drink?","ja":"えっと、ミアよ。何か飲む？"},
      {"s":1,"en":"Sure, I'd love one.","ja":"うん、ぜひ。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"Long time no see!","ja":"久しぶり！","note":"久々に会った相手へのカジュアルなあいさつ。"},
      {"en":"Happens all the time.","ja":"よくあることだよ。","note":"謝られた時、気まずさを和らげる一言。"},
      {"en":"Sure, I'd love one.","ja":"うん、ぜひ。","note":"申し出や誘いに喜んで応じる言い方。"}
    ],
    "yourTurn": {"ja":"ホストのサムとどういう知り合いか聞こう","en":"So, how do you know Sam?"}
  },
  {"id":"b1-buy-a-cookie","band":1,"scene":"cafe","title":"What's the Password?","titleJa":"Wi-Fiのパスワード","situation":"カフェでレポート作業。Wi-Fiを使いたい。","cast":[{"name":"Barista","role":"店員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Hi. Do you have Wi-Fi here?","ja":"すみません。ここってWi-Fiありますか？","key":true},
      {"s":0,"en":"Yep. The password's on your receipt.","ja":"ありますよ。パスワードはレシートに書いてあります。"},
      {"s":1,"en":"Oh, I didn't get a receipt.","ja":"あ、レシートもらってないです。"},
      {"s":0,"en":"No problem. It's 'buyacookie.' All lowercase.","ja":"大丈夫。「buyacookie」です。全部小文字。"},
      {"s":1,"en":"Sorry, could you spell that?","ja":"すみません、つづりを教えてもらえますか？","key":true},
      {"s":0,"en":"B-U-Y, A, C-O-O-K-I-E.","ja":"B-U-Y、A、C-O-O-K-I-E。"},
      {"s":1,"en":"Wait... do I have to buy a cookie?","ja":"待って…クッキーを買わなきゃダメなの？","fx":"surprise"},
      {"s":0,"en":"No, no. That's just the password.","ja":"いやいや。ただのパスワードです。","fx":"laugh"},
      {"s":1,"en":"Ha! Okay. I'll take one anyway.","ja":"はは！じゃあ、やっぱり一つください。","key":true,"fx":"laugh"},
      {"s":0,"en":"Good call. They're still warm!","ja":"いい判断！まだ温かいですよ！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Do you have Wi-Fi here?","ja":"ここWi-Fiありますか？","note":"続けて What's the password? と聞こう。"},
      {"en":"Could you spell that?","ja":"つづりを教えてもらえますか？","note":"名前やパスワードの聞き取りに必須。"},
      {"en":"I'll take one.","ja":"一つください。","note":"買うと決めたときの自然な言い方。"}
    ],
    "yourTurn": {"ja":"使えるコンセントがあるか聞いてみよう","en":"Is there an outlet I can use?"}
  },
  {"id":"b1-wrong-floor","band":1,"scene":"hotel","title":"Room 1208... or 1802?","titleJa":"カードキーが開かない","situation":"ホテルの部屋に入れない。フロントに相談する。","cast":[{"name":"Clerk","role":"フロント係","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hi. My key card doesn't work.","ja":"すみません。カードキーが使えないんです。","key":true},
      {"s":0,"en":"Oh, sorry about that. What's your room number?","ja":"それは失礼しました。お部屋番号は？"},
      {"s":1,"en":"It's twelve-oh-eight.","ja":"1208です。"},
      {"s":0,"en":"Let me check... Ah. You're in eighteen-oh-two.","ja":"確認しますね…あ。お客様は1802号室です。","fx":"surprise"},
      {"s":1,"en":"Eighteen? Oh no. No wonder!","ja":"18階？しまった。どうりで！","key":true,"fx":"laugh"},
      {"s":0,"en":"Ha, it happens. Anything else?","ja":"よくありますよ。ほかに何か？"},
      {"s":1,"en":"Yes. Could I get an extra pillow?","ja":"はい。枕をもう一つもらえますか？","key":true},
      {"s":0,"en":"Sure. I'll send one up to eighteen-oh-two.","ja":"はい。1802号室にお届けしますね。","fx":"laugh"},
      {"s":1,"en":"Thanks! I won't forget it this time.","ja":"どうも！今度は忘れません。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"My ~ doesn't work.","ja":"〜が使えません。","note":"key card, Wi-Fi, シャワーなど何にでも。"},
      {"en":"No wonder.","ja":"どうりで。","note":"原因がわかって納得した時のひと言。"},
      {"en":"Could I get an extra ~?","ja":"〜をもう一つもらえますか？","note":"towel, blanket などホテルで頻出。"}
    ],
    "yourTurn": {"ja":"朝食は何時からか聞いてみよう","en":"What time does breakfast start?"}
  },
  {"id":"b1-pineapple-again","band":1,"scene":"phone","title":"Pineapple Again?","titleJa":"いつものピザ","situation":"金曜の夜。電話でピザの配達を頼む。","cast":[{"name":"Tony","role":"ピザ屋の店員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Tony's Pizza. Pickup or delivery?","ja":"トニーズピザです。お持ち帰りですか、配達ですか？","fx":"ring"},
      {"s":1,"en":"Delivery, please. Can I get a large pizza?","ja":"配達でお願いします。Lサイズのピザを一つ。","key":true},
      {"s":0,"en":"Sure. What toppings?","ja":"はい。トッピングは？"},
      {"s":1,"en":"Half pepperoni, half pineapple.","ja":"半分ペパロニ、半分パイナップルで。"},
      {"s":0,"en":"Got it. What's the address?","ja":"了解。ご住所は？"},
      {"s":1,"en":"It's twenty-five Pine Street, Apartment 4B.","ja":"パイン通り25番地、4B号室です。","key":true},
      {"s":0,"en":"Wait... 4B? Pineapple again? Every Friday?","ja":"待って…4B？またパイナップル？毎週金曜の？","fx":"surprise"},
      {"s":1,"en":"Ha! Yeah, that's me. How long will it be?","ja":"はは！はい、私です。どのくらいかかりますか？","key":true,"fx":"laugh"},
      {"s":0,"en":"For our favorite customer? Twenty minutes. Free garlic bread too!","ja":"常連さんだからね。20分。ガーリックブレッドもサービス！","fx":"cheer"},
      {"s":1,"en":"No way! You're the best!","ja":"うそ！最高！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Delivery, please.","ja":"配達でお願いします。","note":"取りに行くなら Pickup, please. と言う。"},
      {"en":"It's ~ Street, Apartment ~.","ja":"住所は〜です。","note":"番号→通り名→部屋番号の順に言う。"},
      {"en":"How long will it be?","ja":"どのくらいかかりますか？","note":"待ち時間を聞く定番。it take でもOK。"}
    ],
    "yourTurn": {"ja":"コーラを2本追加したいと伝えよう","en":"Can I also get two Cokes?"}
  },
  {"id":"b1-sugar-next-door","band":1,"scene":"home","title":"Hi, Neighbor!","titleJa":"お隣さんにあいさつ","situation":"引っ越したばかり。隣の部屋に砂糖を借りに行く。","cast":[{"name":"Sam","role":"隣人","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hi! I just moved in next door.","ja":"こんにちは！隣に引っ越してきました。","key":true},
      {"s":0,"en":"Oh, hi! Welcome! I'm Sam.","ja":"あら、こんにちは！ようこそ！サムです。"},
      {"s":1,"en":"I'm Haruto. Sorry, could I borrow some sugar?","ja":"ハルトです。すみません、砂糖を少し借りてもいいですか？","key":true},
      {"s":0,"en":"Sure! Wait... next door? Do you play guitar?","ja":"もちろん！待って…お隣？ギター弾いてる？","fx":"surprise"},
      {"s":1,"en":"Uh, yes. Every night. Is it too loud?","ja":"えっと、はい。毎晩。うるさいですか？","key":true,"fx":"sad"},
      {"s":0,"en":"No, I love it! Do you take requests?","ja":"ううん、大好き！リクエストって受け付けてる？","fx":"cheer"},
      {"s":1,"en":"Ha! Sure, why not?","ja":"はは！もちろん、いいですよ。","fx":"laugh"},
      {"s":0,"en":"Here's your sugar. One song tonight, okay?","ja":"はい、砂糖。今夜一曲お願いね？"},
      {"s":1,"en":"Deal! Thanks so much, Sam.","ja":"決まり！本当にありがとう、サム。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"I just moved in next door.","ja":"隣に越してきました。","note":"引っ越しのあいさつの第一声。"},
      {"en":"Could I borrow some ~?","ja":"〜を少し借りてもいいですか？","note":"物を借りるときの丁寧な頼み方。"},
      {"en":"Is it too loud?","ja":"うるさいですか？","note":"相手に迷惑か気づかう一言。"}
    ],
    "yourTurn": {"ja":"何かあったらいつでも言ってね、と伝えよう","en":"Let me know if you ever need anything."}
  },
  {"id":"b1-youre-on-mute","band":1,"scene":"online","title":"You're on Mute!","titleJa":"ミュートのまま！","situation":"オンライン授業。先生に当てられたけど…","cast":[{"name":"Ms. Lee","role":"先生","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Okay, Kenta. What do you think?","ja":"じゃあケンタ。どう思う？"},
      {"s":1,"en":"I think it's a great idea, because...","ja":"いいアイデアだと思います、なぜなら…"},
      {"s":0,"en":"Kenta? We can't hear you. You're on mute.","ja":"ケンタ？聞こえないよ。ミュートになってる。","fx":"surprise"},
      {"s":1,"en":"Oh! Sorry, I was on mute. Can you hear me now?","ja":"あっ！すみません、ミュートでした。今、聞こえますか？","key":true,"fx":"rush"},
      {"s":0,"en":"Yes, loud and clear.","ja":"うん、はっきり聞こえる。"},
      {"s":1,"en":"Sorry, what was the question again?","ja":"すみません、質問は何でしたっけ？","key":true},
      {"s":0,"en":"Ha! Do you like online classes?","ja":"はは！オンライン授業は好き？","fx":"laugh"},
      {"s":1,"en":"Yes! I can stay in my pajamas.","ja":"はい！パジャマのままでいられるので。","fx":"laugh"},
      {"s":0,"en":"Me too, actually. Don't tell anyone!","ja":"実は私も。誰にも言わないでね！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Can you hear me now?","ja":"今、聞こえますか？","note":"オンライン通話のつながり確認の定番。"},
      {"en":"Sorry, I was on mute.","ja":"すみません、ミュートでした。","note":"オンラインで一番よく使う謝り方。"},
      {"en":"What was the question again?","ja":"質問は何でしたっけ？","note":"again で「もう一度教えて」の意味に。"}
    ],
    "yourTurn": {"ja":"カメラをオフにしてもいいか聞いてみよう","en":"Is it okay if I turn off my camera?"}
  },
  {"id":"b2-change-my-order","band":2,"scene":"restaurant","title":"Wait, Change My Order!","titleJa":"注文を変えたい","situation":"レストランで注文後、やっぱり別の料理に変えたくなった。","cast":[{"name":"Server","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Here's your water. Your burger will be out in a few minutes.","ja":"お水です。バーガーはもう少しでお持ちしますね。"},
      {"s":1,"en":"Actually, sorry... is it too late to change my order?","ja":"あの、すみません…注文を変えるにはもう遅いですか？","key":true},
      {"s":0,"en":"Let me check. What would you like instead?","ja":"確認しますね。代わりに何になさいますか？"},
      {"s":1,"en":"Could I switch to the chicken salad?","ja":"チキンサラダに変えてもらえますか？","key":true},
      {"s":0,"en":"Oh no, the kitchen already started your burger.","ja":"あっ、キッチンがもうバーガーを作り始めてます。","fx":"surprise"},
      {"s":1,"en":"Ah, okay. Never mind, then. I'll keep the burger.","ja":"あ、そうですか。じゃあやっぱりいいです。バーガーのままで。","key":true},
      {"s":0,"en":"Tell you what. I'll bring the salad too, on the house.","ja":"じゃあこうしましょう。サラダもサービスでお持ちします。","fx":"cheer"},
      {"s":1,"en":"Seriously? That's so nice of you. Thank you!","ja":"本当ですか？優しいですね。ありがとう！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Is it too late to ~?","ja":"〜するにはもう遅いですか？","note":"変更やキャンセルを頼む前置きに便利。"},
      {"en":"Could I switch to ~?","ja":"〜に変えてもらえますか？","note":"注文変更の定番。change より軽く自然。"},
      {"en":"Never mind.","ja":"やっぱりいいです。","note":"頼みを取り下げる一言。失礼ではない。"}
    ],
    "yourTurn": {"ja":"ドレッシングを別添えにしてほしいと頼もう","en":"Could I get the dressing on the side?"}
  },
  {"id":"b2-movie-night-plans","band":2,"scene":"campus","title":"Movie Night Mix-Up","titleJa":"週末の映画の約束","situation":"キャンパスで友達と週末の映画の予定を決める。","cast":[{"name":"Mia","role":"友達","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hey! Are you free Saturday? That new sci-fi movie just came out.","ja":"ねえ！土曜ひま？あの新しいSF映画、公開されたよ。"},
      {"s":1,"en":"Oh, I'd love to go! What time works for you?","ja":"おー、行きたい！何時が都合いい？","key":true},
      {"s":0,"en":"How about the seven o'clock show?","ja":"7時の回はどう？"},
      {"s":1,"en":"Seven's a little early for me. Can we make it nine?","ja":"7時はちょっと早いな。9時にできる？","key":true},
      {"s":0,"en":"Sure. Oh wait... my little sister is visiting that weekend.","ja":"いいよ。あ、待って…その週末、妹が遊びに来るんだった。","fx":"surprise"},
      {"s":1,"en":"No worries. Want to bring her along?","ja":"大丈夫。一緒に連れてくる？","key":true},
      {"s":0,"en":"Really? She'll freak out. She's obsessed with sci-fi!","ja":"ほんと？大喜びするよ。SFが大好きなの！","fx":"cheer"},
      {"s":1,"en":"Perfect. I'll grab three tickets online right now.","ja":"決まりだね。今すぐネットでチケット3枚取るよ。","fx":"rush"}
    ],
    "phrases": [
      {"en":"What time works for you?","ja":"何時が都合いい？","note":"相手の都合を聞く自然な言い方。"},
      {"en":"Can we make it ~?","ja":"〜にできる？","note":"時間や日にちの変更を提案するときに。"},
      {"en":"Want to bring ~ along?","ja":"〜も連れてくる？","note":"Do you を省いたカジュアルな誘い方。"}
    ],
    "yourTurn": {"ja":"映画の前に夕飯を食べようと提案しよう","en":"Want to grab dinner before the movie?"}
  },
  {"id":"b2-early-check-in","band":2,"scene":"hotel","title":"Too Early to Check In","titleJa":"早めのチェックイン","situation":"朝10時にホテルに到着。早く部屋に入れないか頼みたい。","cast":[{"name":"Clerk","role":"フロント係","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Good morning! Are you checking in?","ja":"おはようございます！チェックインですか？"},
      {"s":1,"en":"Yes, but I know I'm really early. Is there any chance I could check in now?","ja":"はい、でもかなり早いのはわかってます。今チェックインできたりしませんか？","key":true},
      {"s":0,"en":"I'm sorry, check-in isn't until three o'clock.","ja":"申し訳ありません、チェックインは3時からなんです。","fx":"sad"},
      {"s":1,"en":"I see. Would it be possible to leave my bags here, then?","ja":"そうですか。では荷物を預けることはできますか？","key":true},
      {"s":0,"en":"Of course. Oh, hold on... A room just opened up!","ja":"もちろんです。あっ、少々お待ちを…今ちょうど一部屋空きました！","fx":"surprise"},
      {"s":1,"en":"No way! Seriously?","ja":"うそ！本当ですか？"},
      {"s":0,"en":"It's on the top floor, with an ocean view. Same price.","ja":"最上階のオーシャンビューです。料金は同じですよ。","fx":"cheer"},
      {"s":1,"en":"Wow, thank you so much. I owe you one!","ja":"わあ、本当にありがとう。恩に着ます！","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"Is there any chance I could ~?","ja":"〜できたりしませんか？","note":"無理を承知で頼むときの丁寧な言い方。"},
      {"en":"Would it be possible to ~?","ja":"〜することは可能ですか？","note":"ホテルや店での丁寧な依頼の定番。"},
      {"en":"I owe you one.","ja":"恩に着ます。","note":"助けてもらった時のカジュアルなお礼。"}
    ],
    "yourTurn": {"ja":"部屋にタオルを追加で届けてほしいと頼もう","en":"Could I get a few extra towels sent up to my room?"}
  },
  {"id":"b2-one-size-too-small","band":2,"scene":"shop","title":"One Size Too Small","titleJa":"サイズを交換したい","situation":"昨日買ったシャツが小さかった。お店で交換を頼む。","cast":[{"name":"Clerk","role":"店員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi there! What can I help you with?","ja":"こんにちは！どうされましたか？"},
      {"s":1,"en":"Hi. I bought this shirt yesterday, but it's a little tight.","ja":"どうも。昨日このシャツを買ったんですが、ちょっときつくて。","key":true},
      {"s":0,"en":"Oh, sorry about that. Do you want to exchange it?","ja":"あら、すみません。交換されますか？"},
      {"s":1,"en":"Yes, please. Do you have it in a large?","ja":"はい、お願いします。Lサイズはありますか？","key":true},
      {"s":0,"en":"Let me look... Hmm, we're sold out of large in blue.","ja":"見てみますね…うーん、青のLは売り切れです。","fx":"sad"},
      {"s":1,"en":"Oh, that's too bad. What about another color?","ja":"あー、残念。ほかの色はどうですか？","key":true},
      {"s":0,"en":"Well, we have one in neon green. It's... very bold.","ja":"えっと、ネオングリーンなら一枚。かなり…派手ですけど。","fx":"laugh"},
      {"s":1,"en":"Bold is fine. I'll take it!","ja":"派手で結構。それにします！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"It's a little tight.","ja":"ちょっときついです。","note":"small より具体的。ゆるいなら loose。"},
      {"en":"Do you have it in ~?","ja":"〜（サイズ・色）はありますか？","note":"サイズ違い・色違いを聞く定番。"},
      {"en":"What about ~?","ja":"〜はどうですか？","note":"代わりの案を出すときの短い一言。"}
    ],
    "yourTurn": {"ja":"交換する前に試着していいか聞こう","en":"Can I try it on first?"}
  },
  {"id":"b2-turn-it-down","band":2,"scene":"home","title":"Turn It Down, Please?","titleJa":"音量を下げてほしい","situation":"明日は試験。ルームメイトの音楽で集中できない。","cast":[{"name":"Jake","role":"ルームメイト","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Hey, Jake? Sorry to bother you.","ja":"ねえ、ジェイク？じゃましてごめんね。","key":true},
      {"s":0,"en":"No problem. What's up?","ja":"いいよ。どうした？"},
      {"s":1,"en":"Would you mind turning the music down a little? I have an exam tomorrow.","ja":"音楽を少し小さくしてもらえないかな？明日試験なんだ。","key":true},
      {"s":0,"en":"Oh, my bad! I didn't realize it was that loud.","ja":"あ、ごめん！そんなにうるさいと思ってなかった。"},
      {"s":1,"en":"Thanks. It's the econ final, so I'm kind of stressed.","ja":"ありがとう。経済学の期末だから、ちょっと焦ってて。","fx":"sad"},
      {"s":0,"en":"Wait, econ? Me too! I was blasting music to stay awake.","ja":"待って、経済学？俺もだよ！眠気覚ましに音楽かけてたんだ。","fx":"surprise"},
      {"s":1,"en":"Seriously? Then why don't we study together?","ja":"うそでしょ？じゃあ一緒に勉強しない？","key":true},
      {"s":0,"en":"Deal. I'll make the coffee.","ja":"決まり。コーヒーは俺がいれるよ。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Sorry to bother you.","ja":"じゃましてごめんね。","note":"頼みごとの前置き。気づかいが伝わる。"},
      {"en":"Would you mind ~ing?","ja":"〜してもらえないかな？","note":"丁寧な依頼。OKなら No problem. と返る。"},
      {"en":"Why don't we ~?","ja":"一緒に〜しない？","note":"提案の定番。理由を聞いているのではない。"}
    ],
    "yourTurn": {"ja":"夜はヘッドホンを使ってほしいと頼もう","en":"Would you mind using headphones at night?"}
  },
  {"id":"b2-ten-feet-apart","band":2,"scene":"cafe","title":"Wait, Are You Mia?","titleJa":"待ち合わせの相手","situation":"満席のカフェ。言語交換の相手を待ちたいが席がない。","cast":[{"name":"Mia","role":"カフェの客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hi, sorry. Is it okay if I sit here? It's packed today.","ja":"すみません、ここ座ってもいいですか？今日混んでて。","key":true},
      {"s":0,"en":"Sure, but I'm saving that seat. I'm meeting my language exchange partner.","ja":"どうぞ。でもその席は取ってあるの。言語交換の相手と会う約束で。"},
      {"s":1,"en":"Oh, me too! Mine should be here by now.","ja":"あ、僕もです！もう来ててもいいはずなんだけど。"},
      {"s":0,"en":"Same. Mine's twenty minutes late. We've only ever texted.","ja":"私も。相手が20分遅刻。メッセージでしか話したことないの。"},
      {"s":1,"en":"Hold on... are you Mia, by any chance?","ja":"ちょっと待って…もしかして、ミアさん？","key":true,"fx":"surprise"},
      {"s":0,"en":"Yes! Wait, you're my partner? I've been sitting here this whole time!","ja":"そう！え、あなたが相手？私ずっとここに座ってたのに！"},
      {"s":1,"en":"And I've been waiting outside by the door!","ja":"僕はずっと入口の外で待ってました！","fx":"laugh"},
      {"s":0,"en":"Oh my gosh. We were, like, ten feet apart!","ja":"うそでしょ。3メートルしか離れてなかったじゃない！"},
      {"s":1,"en":"Ha! Well, it's nice to finally meet you!","ja":"はは！じゃあ改めて、やっと会えましたね！","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"Is it okay if I ~?","ja":"〜してもいいですか？","note":"気軽に許可を取る言い方。Can I ~? より丁寧。"},
      {"en":"~, by any chance?","ja":"もしかして〜ですか？","note":"文末に付けると遠慮がちな確認になる。"},
      {"en":"Nice to finally meet you.","ja":"やっと会えましたね。","note":"ネットで知り合った人との初対面に。"}
    ],
    "yourTurn": {"ja":"何を飲むか聞いて、おごると申し出よう","en":"What are you having? It's on me."}
  },
  {"id":"b2-first-day-stylist","band":2,"scene":"phone","title":"Any Openings Today?","titleJa":"美容院を電話予約","situation":"週末のパーティー前に髪を切りたい。美容院に電話する。","cast":[{"name":"Receptionist","role":"受付","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Studio Nine, how can I help you?","ja":"スタジオ・ナインです。ご用件をどうぞ。","fx":"ring"},
      {"s":1,"en":"Hi, I'd like to get a haircut. Do you have any openings Saturday?","ja":"もしもし、カットをお願いしたくて。土曜に空きはありますか？","key":true},
      {"s":0,"en":"Sorry, Saturday's fully booked. How about next Tuesday at four?","ja":"すみません、土曜は満席で。来週の火曜4時はいかがですか？"},
      {"s":1,"en":"Oh no. I've got a party Saturday night.","ja":"うーん。土曜の夜にパーティーがあるんです。","fx":"sad"},
      {"s":0,"en":"Oh, wait. We have one opening today at three, with our new stylist.","ja":"あ、待って。今日の3時に一枠だけ。新人スタイリストですけど。","fx":"surprise"},
      {"s":1,"en":"Today at three? That works! Is he good?","ja":"今日の3時？大丈夫です！その人、上手ですか？","key":true},
      {"s":0,"en":"He's... very excited. It's his first day.","ja":"彼は…すごくやる気です。今日が初日なので。"},
      {"s":1,"en":"Oh. Um, on second thought, is Tuesday still open?","ja":"あ…えっと、やっぱり火曜ってまだ空いてます？","key":true,"fx":"laugh"},
      {"s":0,"en":"Ha! I'll put you down for Tuesday at four.","ja":"ふふ！では火曜の4時でお取りしますね。"}
    ],
    "phrases": [
      {"en":"Do you have any openings ~?","ja":"〜に空きはありますか？","note":"予約の空きを聞く定番。opening=空き枠。"},
      {"en":"That works.","ja":"それで大丈夫です。","note":"日時の提案にOKを出す自然な一言。"},
      {"en":"On second thought, ~","ja":"やっぱり〜","note":"考え直した時の前置き。角が立たない。"}
    ],
    "yourTurn": {"ja":"カットだけだといくらか聞こう","en":"How much is it for just a cut?"}
  },
  {"id":"b2-forty-two-umbrellas","band":2,"scene":"station","title":"Left It on the Train","titleJa":"電車に忘れ物","situation":"電車に傘を忘れた。駅の忘れ物窓口で相談する。","cast":[{"name":"Staff","role":"駅員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. I think I left my umbrella on the train.","ja":"すみません。電車に傘を忘れたみたいなんです。","key":true},
      {"s":0,"en":"Okay. Which line, and about what time?","ja":"わかりました。何線の、何時ごろですか？"},
      {"s":1,"en":"The Red Line, around eight-thirty. I was in the last car.","ja":"レッドラインの8時半ごろです。一番後ろの車両でした。"},
      {"s":0,"en":"Can you describe it for me?","ja":"どんな傘か教えてもらえますか？"},
      {"s":1,"en":"Sure. It's black, with a wooden handle.","ja":"はい。黒くて、持ち手が木なんです。","key":true},
      {"s":0,"en":"Hmm. Today we have... forty-two black umbrellas.","ja":"うーん。今日の黒い傘は…42本ありますね。","fx":"surprise"},
      {"s":1,"en":"Forty-two?! Oh, wait. There's a little duck sticker on the handle.","ja":"42本？！あ、待って。持ち手に小さいアヒルのシールが！","fx":"laugh"},
      {"s":0,"en":"A duck... a duck... Is this it?","ja":"アヒル…アヒル…これですか？"},
      {"s":1,"en":"That's the one! Thank you so much!","ja":"それです！本当にありがとうございます！","key":true,"fx":"cheer"},
      {"s":0,"en":"No problem. Maybe get a yellow one next time.","ja":"どういたしまして。次は黄色い傘にしたらどうです？","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I think I left my ~ on the train.","ja":"電車に〜を忘れたみたいです。","note":"忘れ物相談の第一声。leave=置き忘れる。"},
      {"en":"It's ~, with ~.","ja":"〜で、〜が付いています。","note":"色→特徴の順に言うと伝わりやすい。"},
      {"en":"That's the one!","ja":"それです！","note":"探し物が見つかった時の決まり文句。"}
    ],
    "yourTurn": {"ja":"見つかったら電話をもらえるか頼もう","en":"Could you call me if it turns up?"}
  },
  {"id":"b2-fifth-or-fifteenth","band":2,"scene":"online","title":"The Fifth or the Fifteenth?","titleJa":"ホストファミリーと通話","situation":"留学前、ホストファミリーとビデオ通話で到着日を確認。","cast":[{"name":"Linda","role":"ホストマザー","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi! Can you see me okay? Oh, there you are!","ja":"ハーイ！ちゃんと見えてる？あ、映った！"},
      {"s":1,"en":"Hi, Linda! Yes, I can see you fine. It's so nice to talk to you!","ja":"こんにちは、リンダ！はい、よく見えてます。お話しできてうれしいです！"},
      {"s":0,"en":"So, we'll pick you up at the airport on the fifth, right?","ja":"それで、5日に空港まで迎えに行けばいいのよね？"},
      {"s":1,"en":"Um, just to make sure... I arrive on the fifteenth. Is that okay?","ja":"えっと、念のため…到着は15日なんです。大丈夫ですか？","key":true,"fx":"surprise"},
      {"s":0,"en":"The fifteenth? Oh, thank goodness! The fifth is my daughter's wedding!","ja":"15日？ああ、よかった！5日は娘の結婚式なのよ！","fx":"laugh"},
      {"s":1,"en":"Perfect timing, then! Is there anything I should bring from Japan?","ja":"じゃあちょうどよかった！日本から何か持っていくものはありますか？","key":true},
      {"s":0,"en":"Just yourself! Well... maybe a few matcha snacks.","ja":"あなただけで十分！まあ…抹茶のお菓子を少しなら。"},
      {"s":1,"en":"Got it. I can't wait to meet you in person!","ja":"了解です。直接会えるのが楽しみです！","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"Just to make sure, ~","ja":"念のため確認ですが、〜","note":"日時や数字を確かめる前置き。失礼にならない。"},
      {"en":"Is there anything I should ~?","ja":"何か〜したほうがいいものはありますか？","note":"相手を気づかって準備を聞く時に。"},
      {"en":"I can't wait to ~.","ja":"〜するのが楽しみです。","note":"わくわく感が伝わる定番。とても自然。"}
    ],
    "yourTurn": {"ja":"空港に着いたらどこで待てばいいか聞こう","en":"Where should I wait for you at the airport?"}
  },
  {"id":"b2-now-everybody-jump","band":2,"scene":"street","title":"Say Cheese... Now Jump!","titleJa":"写真を撮ってもらう","situation":"旅行中の街角。友達との写真を通りすがりの人に頼む。","cast":[{"name":"Local","role":"通りすがりの人","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me, could you take a picture of us?","ja":"すみません、写真を撮ってもらえますか？","key":true},
      {"s":0,"en":"Sure! Oh, nice camera. Okay, everybody squeeze in!","ja":"いいよ！おっ、いいカメラだね。じゃあみんな寄って！"},
      {"s":1,"en":"Thanks! Could you get the bridge in the background?","ja":"ありがとう！橋を背景に入れてもらえますか？","key":true},
      {"s":0,"en":"Of course. Hmm... a little to the left. More. Chin up!","ja":"もちろん。うーん…もう少し左。もっと。あごを上げて！","fx":"rush"},
      {"s":1,"en":"Um... are you a photographer or something?","ja":"あの…もしかしてカメラマンか何かですか？","key":true,"fx":"surprise"},
      {"s":0,"en":"Ha, I used to shoot weddings. Okay, now everybody jump!","ja":"はは、昔は結婚式を撮ってたんだ。よし、みんなジャンプ！","fx":"laugh"},
      {"s":1,"en":"Jump? Okay! One, two, three!","ja":"ジャンプ？はい！いち、に、さん！","fx":"rush"},
      {"s":0,"en":"Got it! Take a look. What do you think?","ja":"撮れた！見てみて。どう？"},
      {"s":1,"en":"No way, this is amazing! Best photo of our whole trip!","ja":"うそ、すごい！この旅行で一番の写真です！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Could you take a picture of us?","ja":"写真を撮ってもらえますか？","note":"旅先の定番のお願い。Excuse me を先に。"},
      {"en":"Could you get ~ in the background?","ja":"〜を背景に入れてもらえますか？","note":"写真の構図をお願いする時に便利。"},
      {"en":"~ or something?","ja":"〜か何かですか？","note":"ぼかして推測する口語。軽い驚きにも。"}
    ],
    "yourTurn": {"ja":"念のためもう一枚撮ってほしいと頼もう","en":"Could you take one more, just in case?"}
  },
  {"id":"b3-flight-canceled","band":3,"scene":"airport","title":"Flight Canceled!","titleJa":"欠航からの振替","situation":"乗る予定の便が突然欠航に。カウンターで振替を頼む。","cast":[{"name":"Agent","role":"係員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Next, please! How can I help you?","ja":"次の方どうぞ！どうされましたか？"},
      {"s":1,"en":"Hi. My flight to Denver just got canceled. Can you rebook me?","ja":"どうも。デンバー行きが欠航になって。振り替えてもらえますか？","key":true},
      {"s":0,"en":"Sure. The next flight with open seats is tomorrow at 6 a.m.","ja":"はい。空席のある次の便は、明日の朝6時です。"},
      {"s":1,"en":"Tomorrow? I have a job interview at noon! Is there anything sooner?","ja":"明日？昼に面接があるんです！もっと早い便はありませんか？","key":true,"fx":"rush"},
      {"s":0,"en":"Let me look... There's one seat tonight. It's a middle seat, right by the restroom.","ja":"確認します…今夜の便に一席だけ。トイレの真横の、真ん中の席ですが。"},
      {"s":1,"en":"Honestly, I don't care. I'll take it!","ja":"正直どこでもいいです。それにします！","key":true,"fx":"laugh"},
      {"s":0,"en":"Done. And here's a meal voucher for the wait.","ja":"取れました。あと、待ち時間用のお食事券です。","fx":"cheer"},
      {"s":1,"en":"You're a lifesaver. Thank you so much!","ja":"命の恩人です。本当にありがとう！"}
    ],
    "phrases": [
      {"en":"Can you rebook me?","ja":"別の便に振り替えてもらえますか？","note":"欠航・遅延時の必須表現。rebook=取り直す。"},
      {"en":"Is there anything sooner?","ja":"もっと早いものはありますか？","note":"代案を求める一言。earlier でもOK。"},
      {"en":"I'll take it.","ja":"それにします。","note":"提示された選択肢を即決するときに。"}
    ],
    "yourTurn": {"ja":"預けた荷物も新しい便に移るか確認しよう","en":"Will my checked bag be moved to the new flight too?"}
  },
  {"id":"b3-wheres-my-package","band":3,"scene":"phone","title":"Where's My Package?","titleJa":"届かない荷物","situation":"「配達済み」なのに荷物が届かない。サポートに電話する。","cast":[{"name":"Ryan","role":"サポート係","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"ShopNow support, this is Ryan. How can I help?","ja":"ShopNowサポートのライアンです。ご用件は？"},
      {"s":1,"en":"Hi. My order says delivered, but I never got it.","ja":"もしもし。注文が配達済みになってるんですが、受け取ってないんです。","key":true},
      {"s":0,"en":"I'm sorry about that. Can I get your order number?","ja":"申し訳ありません。注文番号をいただけますか？"},
      {"s":1,"en":"Sure. It's four, eight, two, seven, one.","ja":"はい。48271です。"},
      {"s":0,"en":"Thanks. It looks like it was left at your side door.","ja":"ありがとうございます。お宅の横のドアに置いたようです。"},
      {"s":1,"en":"Side door? I live in an apartment. There's no side door!","ja":"横のドア？アパート住まいなので、そんなドアありません！","fx":"surprise"},
      {"s":0,"en":"Oh, then it went to the wrong address. I can send a new one or refund you.","ja":"あっ、では誤配ですね。新しい品を送るか、返金いたします。"},
      {"s":1,"en":"A refund, please. And could you email me a confirmation?","ja":"返金でお願いします。あと、確認メールを送ってもらえますか？","key":true},
      {"s":0,"en":"Absolutely. You'll get it in about five minutes.","ja":"もちろんです。5分ほどで届きます。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"It says ~, but ...","ja":"〜となっていますが、実は…","note":"表示と事実が違うことを説明する型。"},
      {"en":"I never got it.","ja":"受け取っていません。","note":"didn't receive it より口語的で自然。"},
      {"en":"Could you email me a confirmation?","ja":"確認メールを送ってもらえますか？","note":"電話の内容を記録に残すための一言。"}
    ],
    "yourTurn": {"ja":"返金にどれくらいかかるか聞こう","en":"How long will the refund take?"}
  },
  {"id":"b3-walk-in-fever","band":3,"scene":"clinic","title":"Walk-In With a Fever","titleJa":"予約なしで受診","situation":"旅行中に熱が出た。予約なしでクリニックへ。","cast":[{"name":"Receptionist","role":"受付","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi there. Do you have an appointment?","ja":"こんにちは。ご予約はありますか？"},
      {"s":1,"en":"No, I don't. I've had a fever since last night. Can I still see a doctor?","ja":"いいえ。昨夜から熱が続いていて。それでも診てもらえますか？","key":true},
      {"s":0,"en":"Sure, but the wait is about two hours. Any other symptoms?","ja":"はい、ただ待ち時間は2時間ほどです。ほかに症状は？"},
      {"s":1,"en":"I have a sore throat and a really bad headache.","ja":"喉が痛くて、頭痛もかなりひどいです。","key":true,"fx":"sad"},
      {"s":0,"en":"Okay. Please fill out this form. Do you have insurance?","ja":"わかりました。この用紙に記入を。保険はお持ちですか？"},
      {"s":1,"en":"Just travel insurance. Is that okay?","ja":"旅行保険だけなんですが、大丈夫ですか？"},
      {"s":0,"en":"That works. Oh! Someone just canceled. The doctor can see you now.","ja":"大丈夫です。あっ！今キャンセルが出ました。すぐ診てもらえますよ。","fx":"surprise"},
      {"s":1,"en":"Really? Perfect timing. Thank you!","ja":"本当に？ナイスタイミング。ありがとうございます！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"I've had ~ since ...","ja":"…から〜が続いています","note":"症状がいつからかを伝える定番の形。"},
      {"en":"Can I still ~?","ja":"それでも〜できますか？","note":"条件が悪くても可能か確かめる時に。"},
      {"en":"I have a sore throat.","ja":"喉が痛いです。","note":"症状は have で言う。headache も同じ。"}
    ],
    "yourTurn": {"ja":"ペニシリンにアレルギーがあると伝えよう","en":"Just so you know, I'm allergic to penicillin."}
  },
  {"id":"b3-wrong-destination","band":3,"scene":"taxi","title":"Union Street? No, Station!","titleJa":"行き先ちがい！","situation":"タクシーで行き先を聞き間違えられた。急いで説明する。","cast":[{"name":"Driver","role":"運転手","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Here we are. Union Street!","ja":"着きましたよ。ユニオン・ストリート！"},
      {"s":1,"en":"Wait, this doesn't look right. I said Union Station.","ja":"待って、なんか違うみたい。ユニオン駅って言ったんです。","key":true,"fx":"surprise"},
      {"s":0,"en":"Oh no, I thought you said Union Street! I'm so sorry.","ja":"しまった、ストリートだと思いました！すみません。"},
      {"s":1,"en":"It's okay, but my train leaves in twenty minutes. Can we still make it?","ja":"大丈夫です、でも電車があと20分で出るんです。まだ間に合いますか？","key":true,"fx":"rush"},
      {"s":0,"en":"If we take the highway, yeah. Hang on!","ja":"高速に乗れば、いけます。つかまってて！","fx":"rush"},
      {"s":1,"en":"Thanks. Um, will I have to pay for the extra distance?","ja":"ありがとう。あの、余分に走った分も払わないといけませんか？","key":true},
      {"s":0,"en":"No way. That was my mistake. I'm turning the meter off.","ja":"とんでもない。こっちのミスです。メーターは止めますね。","fx":"cheer"},
      {"s":1,"en":"You're the best. Thank you!","ja":"最高です。ありがとう！"}
    ],
    "phrases": [
      {"en":"This doesn't look right.","ja":"なんか違うみたい。","note":"That's wrong. より穏やかに違和感を伝える。"},
      {"en":"Can we still make it?","ja":"まだ間に合いますか？","note":"make it=間に合う。急ぐ時の必須表現。"},
      {"en":"Will I have to pay for ~?","ja":"〜の分も払う必要がありますか？","note":"相手を責めずに追加料金を確認できる。"}
    ],
    "yourTurn": {"ja":"駅の正面入口で降ろしてほしいと頼もう","en":"Could you drop me off at the main entrance?"}
  },
  {"id":"b3-charged-twice","band":3,"scene":"station","title":"Charged Twice at the Gate","titleJa":"改札で二重請求？","situation":"地下鉄の改札で、運賃が二回引かれた気がする。駅員に相談。","cast":[{"name":"Agent","role":"駅員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. I think I got charged twice at the gate.","ja":"すみません。改札で二回引かれたみたいなんです。","key":true},
      {"s":0,"en":"Okay. What happened exactly?","ja":"なるほど。何があったんですか？"},
      {"s":1,"en":"It showed an error, so I tapped again. Then my app showed two charges.","ja":"エラーが出たので、もう一回タッチしたんです。そしたらアプリに二回分の請求が。","key":true},
      {"s":0,"en":"Hmm. Did you tap your whole wallet?","ja":"うーん。財布ごとタッチしました？"},
      {"s":1,"en":"Um... yeah. Why?","ja":"えっと…はい。なんでですか？"},
      {"s":0,"en":"If there are two cards in there, the gate might charge the other one.","ja":"中にカードが二枚あると、もう一枚の方に請求されることがあるんです。","fx":"surprise"},
      {"s":1,"en":"Oh! So my credit card got charged too? Can I get a refund for that?","ja":"えっ！じゃあクレカにも請求が？それって返金してもらえますか？","key":true},
      {"s":0,"en":"Sure. Just fill out this form. It takes a few days.","ja":"はい。この用紙に記入してください。数日かかります。"},
      {"s":1,"en":"Got it. Lesson learned: one card at a time!","ja":"わかりました。教訓：カードは一枚ずつ！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I think I got charged twice.","ja":"二重に請求されたみたいです。","note":"請求トラブルの定番。I think で角が立たない。"},
      {"en":"It showed an error, so I ~.","ja":"エラーが出たので〜しました。","note":"起きた順に説明すると伝わりやすい。"},
      {"en":"Can I get a refund for ~?","ja":"〜の返金はできますか？","note":"返金を頼む基本形。for の後に対象を。"}
    ],
    "yourTurn": {"ja":"用紙の書き方を手伝ってほしいと頼もう","en":"Sorry, could you help me fill this out?"}
  },
  {"id":"b3-key-card-mystery","band":3,"scene":"hotel","title":"The Key Card Mystery","titleJa":"カードキーの謎","situation":"製氷機から戻ったら、カードキーで部屋に入れない。","cast":[{"name":"Clerk","role":"フロント係","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hi, sorry. My key card stopped working.","ja":"すみません。カードキーが使えなくなっちゃって。","key":true},
      {"s":0,"en":"Oh, that happens sometimes. What's your room number?","ja":"ああ、たまにあるんです。お部屋番号は？"},
      {"s":1,"en":"Twelve-oh-eight. I tried it, like, five times.","ja":"1208です。5回くらい試したんですけど。"},
      {"s":0,"en":"Let me check... Actually, you're in eight-twelve, not twelve-oh-eight.","ja":"確認しますね…あの、お客様は1208ではなく812号室です。","fx":"surprise"},
      {"s":1,"en":"Wait, seriously? So I was trying to open someone else's door?","ja":"えっ、本当に？じゃあ他人の部屋を開けようとしてたってこと？"},
      {"s":0,"en":"It happens more than you'd think. Here's a new key, just in case.","ja":"意外とよくあるんですよ。念のため新しいキーをどうぞ。","fx":"laugh"},
      {"s":1,"en":"Thanks. Sorry about the mix-up. That explains a lot.","ja":"どうも。お騒がせしました。それで全部納得です。","key":true},
      {"s":0,"en":"No worries. Anything else I can help with?","ja":"大丈夫ですよ。他に何かございますか？"},
      {"s":1,"en":"Um, yeah. I left my ice bucket outside their door.","ja":"えっと、はい。その部屋の前に氷のバケツを置いてきちゃいました。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"My ~ stopped working.","ja":"〜が使えなくなりました。","note":"故障やトラブルを伝える基本の形。"},
      {"en":"Sorry about the mix-up.","ja":"お騒がせしてすみません。","note":"取り違えや勘違いを軽く謝る一言。"},
      {"en":"That explains a lot.","ja":"それで納得です。","note":"原因がわかって腑に落ちた時に。"}
    ],
    "yourTurn": {"ja":"部屋のエアコンも効かないと伝えよう","en":"Also, the AC in my room doesn't seem to be working."}
  },
  {"id":"b3-accidentally-to-go","band":3,"scene":"restaurant","title":"Dinner, Accidentally To-Go","titleJa":"料理が来ない！","situation":"注文から40分。料理がまだ来ない。映画の時間が迫る。","cast":[{"name":"Server","role":"店員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Excuse me. We ordered forty minutes ago. Could you check on our food?","ja":"すみません。40分前に注文したんですが、料理を確認してもらえますか？","key":true},
      {"s":0,"en":"I'm so sorry. Let me check with the kitchen.","ja":"大変申し訳ありません。キッチンに確認してきます。"},
      {"s":1,"en":"Thanks. We have a movie at eight.","ja":"お願いします。8時から映画なので。"},
      {"s":0,"en":"Found it. The kitchen thought it was a to-go order.","ja":"わかりました。キッチンが持ち帰りの注文だと勘違いしてました。","fx":"surprise"},
      {"s":1,"en":"To-go? So where is it now?","ja":"持ち帰り？じゃあ料理は今どこに？"},
      {"s":0,"en":"In a bag at the pickup counter. I'll have them make it fresh.","ja":"受け取りカウンターの袋の中です。すぐ作り直させます。","fx":"sad"},
      {"s":1,"en":"Actually, we're running out of time. Can we just take it to go?","ja":"いや、もう時間がなくて。そのまま持ち帰りにできますか？","key":true,"fx":"rush"},
      {"s":0,"en":"Ha, sure thing. Enjoy your movie... and your pasta!","ja":"ははっ、もちろん。映画と…パスタを楽しんで！","fx":"laugh"},
      {"s":1,"en":"Thanks for sorting it out!","ja":"対応してくれてありがとう！","key":true}
    ],
    "phrases": [
      {"en":"Could you check on ~?","ja":"〜がどうなっているか見てもらえますか？","note":"催促を丁寧に伝える定番。怒らずに言える。"},
      {"en":"We're running out of time.","ja":"時間がなくなってきています。","note":"急いでいる事情を伝える一言。"},
      {"en":"Thanks for sorting it out.","ja":"解決してくれてありがとう。","note":"sort out=問題を片付ける。お礼の締めに。"}
    ],
    "yourTurn": {"ja":"お会計も一緒に持ってきてほしいと頼もう","en":"Could you bring the check with it, too?"}
  },
  {"id":"b3-water-from-above","band":3,"scene":"home","title":"Drip, Drip, Drip","titleJa":"上の階から水漏れ","situation":"夜、部屋の天井から水が。上の階の住人を訪ねる。","cast":[{"name":"Neighbor","role":"上の階の住人","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hello? Oh, hi. Can I help you?","ja":"はい？あ、どうも。何かご用ですか？","fx":"ring"},
      {"s":1,"en":"Hi. I hate to bother you this late, but I live right below you.","ja":"こんばんは。夜遅くにすみません、真下の部屋の者なんですが。","key":true},
      {"s":0,"en":"Oh, sure. Is something wrong?","ja":"ああ、はい。何かありました？"},
      {"s":1,"en":"There's water coming through my ceiling. Is everything okay up here?","ja":"天井から水が漏れてきてるんです。こちらは大丈夫ですか？","key":true,"fx":"rush"},
      {"s":0,"en":"Water? Oh no... I left the bath running!","ja":"水？しまった…お風呂のお湯を出しっぱなしだ！","fx":"surprise"},
      {"s":1,"en":"Could you turn it off? It's dripping right onto my bed!","ja":"止めてもらえますか？ちょうどベッドの上に垂れてるんです！","fx":"rush"},
      {"s":0,"en":"Done! I'm so sorry. I fell asleep on the couch.","ja":"止めました！本当にすみません。ソファで寝ちゃってて。"},
      {"s":1,"en":"It's okay. But we should probably let the landlord know.","ja":"大丈夫です。でも大家さんには知らせたほうがよさそうですね。","key":true},
      {"s":0,"en":"You're right. And... I'm buying you a new pillow.","ja":"そうですね。それと…新しい枕、買わせてください。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I hate to bother you, but ~","ja":"お手数ですが〜／申し訳ないのですが〜","note":"Sorry to bother you より一段丁寧な前置き。"},
      {"en":"There's water coming through ~.","ja":"〜から水が漏れてきています。","note":"水漏れの説明に。leaking を使ってもOK。"},
      {"en":"We should probably ~.","ja":"〜したほうがよさそうですね。","note":"probably を入れると提案がやわらかい。"}
    ],
    "yourTurn": {"ja":"床を拭くタオルを貸してほしいと頼もう","en":"Do you have some towels I could borrow?"}
  },
  {"id":"b3-due-tomorrow-or-not","band":3,"scene":"campus","title":"Due Tomorrow... Or Not?","titleJa":"締め切り延長のお願い","situation":"明日締切のレポート。パソコンが壊れ、教授に相談する。","cast":[{"name":"Prof. Reed","role":"教授","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Professor Reed, do you have a minute? It's about the essay.","ja":"リード先生、少しお時間いいですか？レポートのことで。","key":true},
      {"s":0,"en":"Sure. What's going on?","ja":"ええ。どうしたの？"},
      {"s":1,"en":"My laptop crashed last night, and I lost most of my work.","ja":"昨夜パソコンが落ちて、書いたものがほとんど消えてしまって。","fx":"sad"},
      {"s":0,"en":"Oh no, that's awful. Did you have a backup?","ja":"まあ、それは大変。バックアップは？"},
      {"s":1,"en":"Only half of it. Could I possibly get a two-day extension?","ja":"半分だけです。締め切りを2日延ばしていただけないでしょうか？","key":true},
      {"s":0,"en":"Well... the deadline is next Friday, not tomorrow.","ja":"ええと…締め切りは明日じゃなくて、来週の金曜よ。","fx":"surprise"},
      {"s":1,"en":"Wait, really? I was up all night panicking!","ja":"え、本当ですか？一晩中パニックだったのに！","fx":"laugh"},
      {"s":0,"en":"Check the syllabus. You have a whole week.","ja":"シラバスを見てね。まるまる1週間あるわ。"},
      {"s":1,"en":"What a relief! From now on, I'm backing up everything.","ja":"ああ、ほっとした！これからは全部バックアップします。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"Do you have a minute?","ja":"少しお時間いいですか？","note":"先生や上司に話しかける時の前置き。"},
      {"en":"Could I possibly ~?","ja":"〜していただけないでしょうか？","note":"possibly で控えめに。目上の人へのお願いに。"},
      {"en":"What a relief!","ja":"ああ、ほっとした！","note":"心配が消えた瞬間のリアクション。"}
    ],
    "yourTurn": {"ja":"大学で使えるパソコンがあるか聞こう","en":"Is there a computer on campus I could use?"}
  },
  {"id":"b3-who-took-my-latte","band":3,"scene":"cafe","title":"Who Took My Latte?","titleJa":"消えたラテ","situation":"アプリで注文したラテ。15分待っても出てこない。","cast":[{"name":"Barista","role":"店員","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Hi, I ordered on the app fifteen minutes ago. Is it ready yet?","ja":"すみません、15分前にアプリで注文したんですが、まだですか？"},
      {"s":0,"en":"Let me see. What's the name on the order?","ja":"確認しますね。注文のお名前は？"},
      {"s":1,"en":"Sakura. An iced vanilla latte.","ja":"サクラです。アイスバニララテ。"},
      {"s":0,"en":"Hmm, it says a delivery driver picked it up.","ja":"うーん、配達ドライバーが受け取ったことになってますね。","fx":"surprise"},
      {"s":1,"en":"But I didn't order delivery. I've been waiting right here!","ja":"でも配達なんて頼んでません。ずっとここで待ってたんです！","key":true},
      {"s":0,"en":"Oh no. He must've grabbed the wrong bag. Somebody's getting a free latte.","ja":"あちゃー。袋を取り違えたんだ。誰かがタダでラテを飲んでますね。","fx":"laugh"},
      {"s":1,"en":"Lucky them. Is there any way you could remake it?","ja":"うらやましい。何とか作り直してもらえませんか？","key":true},
      {"s":0,"en":"Absolutely. And this time, I'll hand it to you myself.","ja":"もちろんです。今度は僕が直接お渡ししますね。","fx":"cheer"},
      {"s":1,"en":"Thanks, I appreciate it. I'm not moving from this spot!","ja":"ありがとう、助かります。ここから一歩も動きません！","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"I've been waiting right here.","ja":"ずっとここで待っていました。","note":"待ち続けていたことを、責めずに伝える。"},
      {"en":"Is there any way you could ~?","ja":"何とか〜してもらえませんか？","note":"難しそうな頼み事を丁寧にする言い方。"},
      {"en":"I appreciate it.","ja":"助かります。","note":"Thanks に添えると感謝がより伝わる。"}
    ],
    "yourTurn": {"ja":"待っている間にWi-Fiのパスワードを聞こう","en":"While I wait, could I get the Wi-Fi password?"}
  },
  {"id":"b4-party-small-talk","band":4,"scene":"party","title":"Small Talk Rescue","titleJa":"パーティーの雑談","situation":"友達の誕生日パーティー。知らない人と二人きりに。","cast":[{"name":"Mia","role":"パーティーの客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"So... how do you know Ken?","ja":"で…ケンとはどういう知り合い？"},
      {"s":1,"en":"We're in the same seminar. What about you?","ja":"同じゼミなんだ。そっちは？"},
      {"s":0,"en":"Oh, we grew up together. I mean, I've known him since kindergarten.","ja":"幼なじみなの。っていうか、幼稚園から知ってる。"},
      {"s":1,"en":"No way! So you must have some embarrassing stories, right?","ja":"うそでしょ！じゃあ恥ずかしい話とか知ってるよね？","key":true,"fx":"surprise"},
      {"s":0,"en":"Oh, tons. He used to cry every time he lost at rock-paper-scissors.","ja":"山ほどね。じゃんけんで負けるたびに泣いてたんだから。","fx":"laugh"},
      {"s":1,"en":"Wait, seriously? He still kind of does that.","ja":"え、マジ？今もちょっとそうだよ。","key":true},
      {"s":0,"en":"Ha! Okay, I like you. Want to team up against him tonight?","ja":"あはは！気に入った。今夜は二人で組んで彼に挑まない？","fx":"laugh"},
      {"s":1,"en":"I'm totally down. Let's do this.","ja":"全然乗る！やってやろう。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"I mean, ~","ja":"っていうか〜／つまり〜","note":"言い直しや補足のつなぎ言葉。会話が自然に続く。"},
      {"en":"No way!","ja":"うそでしょ！／まさか！","note":"驚きのリアクション。否定ではなく話を盛り上げる一言。"},
      {"en":"I'm down.","ja":"乗った！／いいね、やる！","note":"誘いへのカジュアルなOK。落ち込んでいる意味ではない。"}
    ],
    "yourTurn": {"ja":"ケンの子どもの頃の話をもっと聞きたいと伝えよう","en":"Okay, now you have to tell me more. What else did he do?"}
  },
  {"id":"b4-roommate-all-nighter","band":4,"scene":"home","title":"Roommate's All-Nighter","titleJa":"ルームメイトの徹夜","situation":"朝6時、ルームメイトの部屋からまだ声がする。","cast":[{"name":"Jake","role":"ルームメイト","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Jake, it's 6 a.m. Did you stay up all night gaming again?","ja":"ジェイク、朝の6時だよ。またゲームで徹夜したの？","key":true},
      {"s":0,"en":"Kind of? I mean, not exactly gaming.","ja":"まあ、そんな感じ？っていうか、ゲームってわけじゃないけど。"},
      {"s":1,"en":"Come on. You have a test at nine. You can't keep putting it off.","ja":"ちょっと。9時からテストでしょ。いつまでも後回しにできないよ。","key":true},
      {"s":0,"en":"That's the thing. I wasn't putting it off. Look at this.","ja":"そこなんだよ。後回しにはしてなかった。これ見て。"},
      {"s":1,"en":"Wait, you were livestreaming yourself studying? Two thousand people watched?","ja":"え、勉強してるところをライブ配信してたの？2000人も見てたの？","fx":"surprise"},
      {"s":0,"en":"Yeah. Turns out people love watching me freak out over math.","ja":"うん。俺が数学でパニクるのを見るのが、みんな大好きらしい。","fx":"laugh"},
      {"s":1,"en":"Okay, that's kind of genius. Did you actually learn anything?","ja":"それはちょっと天才かも。で、ちゃんと身についたの？","key":true},
      {"s":0,"en":"Honestly? No. Can you quiz me on the way to class?","ja":"正直？全然。教室に行く途中で問題出してくれない？","fx":"sad"}
    ],
    "phrases": [
      {"en":"stay up all night","ja":"徹夜する","note":"stay upは「寝ずに起きている」。夜更かしにも使う。"},
      {"en":"put ~ off","ja":"〜を後回しにする","note":"keep putting it offで「ずるずる先延ばし」。"},
      {"en":"kind of ~","ja":"ちょっと〜／わりと〜","note":"言い切りを和らげる口癖。Kind of?だけなら「まあね」。"}
    ],
    "yourTurn": {"ja":"先に朝ごはんを食べてから問題を出すと提案しよう","en":"Let's grab some breakfast first, and then I'll quiz you."}
  },
  {"id":"b4-movie-hot-take","band":4,"scene":"cafe","title":"Hot Take on a Movie","titleJa":"映画の感想バトル","situation":"映画を観た帰り、カフェで友達と感想を語る。","cast":[{"name":"Emma","role":"友達","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"So? What did you think? Be honest.","ja":"で？どうだった？正直に言って。"},
      {"s":1,"en":"Honestly? It was kind of slow at first, but the ending blew me away.","ja":"正直？最初はちょっと退屈だったけど、ラストには圧倒されたよ。","key":true},
      {"s":0,"en":"Right? That twist! I didn't see that coming at all.","ja":"でしょ？あのどんでん返し！全然読めなかった。","key":true,"fx":"surprise"},
      {"s":1,"en":"Same. But I didn't really get why the brother turned on him.","ja":"だよね。でも、なんで兄が彼を裏切ったのかよくわからなかった。"},
      {"s":0,"en":"Oh, I think he was jealous the whole time. Rewatch it.","ja":"ずっと嫉妬してたんだと思う。もう一回観てみて。"},
      {"s":1,"en":"Maybe. I mean, I'm not sure I'd sit through three hours again.","ja":"かもね。っていうか、3時間をもう一回耐えられる自信ないかも。","key":true},
      {"s":0,"en":"Well, too bad. My cousin wrote it. You're meeting her Saturday.","ja":"残念でした。脚本、私のいとこなの。土曜に会ってもらうから。","fx":"surprise"},
      {"s":1,"en":"Oh. In that case, it was a masterpiece. Totally a masterpiece.","ja":"あ。それなら傑作だったよ。完全に傑作。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"~ blew me away.","ja":"〜に圧倒された","note":"感動や衝撃を伝える。amazingより気持ちがこもる。"},
      {"en":"I didn't see that coming.","ja":"それは予想外だった","note":"展開や出来事に驚いたときの定番リアクション。"},
      {"en":"sit through ~","ja":"〜を最後まで我慢して観る","note":"長い映画や会議に。退屈さがにじむ句動詞。"}
    ],
    "yourTurn": {"ja":"主演俳優の演技は本当によかったとほめよう","en":"I have to say, the lead actor was incredible, though."}
  },
  {"id":"b4-chatty-taxi-driver","band":4,"scene":"taxi","title":"The Chatty Driver","titleJa":"おしゃべりな運転手","situation":"出張先のタクシー。運転手が話しかけてくる。","cast":[{"name":"Driver","role":"運転手","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"First time in Chicago?","ja":"シカゴは初めて？"},
      {"s":1,"en":"Yeah, I'm here for a conference. It's kind of a big deal for me.","ja":"ええ、学会で来たんです。私にとってはわりと大事なイベントで。"},
      {"s":0,"en":"Nice! You gotta try deep-dish pizza before you head out.","ja":"いいね！帰る前にディープディッシュピザは食べなきゃ。"},
      {"s":1,"en":"Everyone keeps saying that. Is it really that good?","ja":"みんなそう言うんです。そんなにおいしいんですか？","key":true},
      {"s":0,"en":"Good? I used to make it. Twenty years at Tony's.","ja":"おいしいかって？俺、作ってたんだよ。トニーズで20年。"},
      {"s":1,"en":"No way. So why'd you switch to driving?","ja":"うそでしょ。じゃあ、なんで運転手に転職したんですか？","key":true,"fx":"surprise"},
      {"s":0,"en":"My wife said I ate too much pizza. Here, take my card.","ja":"妻にピザ食べすぎって言われてね。ほら、これ持っていきな。","fx":"laugh"},
      {"s":1,"en":"Wait, a free pizza coupon? Okay, you just made my day.","ja":"え、ピザの無料券？もう、おかげで最高の一日です。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"head out","ja":"出発する・帰る","note":"その場を離れる時の口語。I'm gonna head out.も定番。"},
      {"en":"Is it really that good?","ja":"そんなにいいの？","note":"thatは「そんなに」。話を広げる質問として便利。"},
      {"en":"You made my day.","ja":"おかげで最高の日になった","note":"ちょっとした親切への最上級のお礼。"}
    ],
    "yourTurn": {"ja":"このあたりで一番おいしい店はどこか聞こう","en":"So where's the best place to get it around here?"}
  },
  {"id":"b4-frozen-teammate","band":4,"scene":"online","title":"The Frozen Teammate","titleJa":"固まるメンバー","situation":"グループ課題のオンライン会議。一人の画面が固まった。","cast":[{"name":"Leo","role":"クラスメイト","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Leo, you froze again. Can you hear me?","ja":"レオ、また固まってるよ。聞こえる？"},
      {"s":0,"en":"Sorry, my Wi-Fi keeps cutting out. Where were we?","ja":"ごめん、Wi-Fiがずっと途切れてて。どこまで話したっけ？","key":true},
      {"s":1,"en":"We were figuring out who's doing the slides.","ja":"誰がスライドを担当するか決めてたところ。","key":true},
      {"s":0,"en":"Oh, right. I mean, I could do them, but I'm kind of swamped this week.","ja":"あ、そうだった。まあ、やれなくはないけど、今週ちょっと手一杯で。"},
      {"s":1,"en":"Okay, no worries. Could you at least look over my draft?","ja":"了解、大丈夫。じゃあ、せめて私の下書きに目を通してくれる？","key":true},
      {"s":0,"en":"Sure, send it over. ...Hello? Did I freeze again?","ja":"いいよ、送って。…もしもし？また固まった？"},
      {"s":1,"en":"No, you're fine. But your cat just typed 'I quit' in the group chat.","ja":"ううん、大丈夫。でも今、猫がグループチャットに「辞めます」って打ったよ。","fx":"surprise"},
      {"s":0,"en":"Wait, what? That wasn't me! Tell everyone it was Mochi!","ja":"え、うそ？俺じゃない！みんなにモチの仕業だって言って！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"cut out","ja":"（音声や電波が）途切れる","note":"通話の定番。You're cutting out.で「声が途切れてる」。"},
      {"en":"figure out ~","ja":"〜を考えて決める・解決する","note":"答えが出るまで考える感じ。日常で超頻出。"},
      {"en":"look over ~","ja":"〜にざっと目を通す","note":"checkより軽いニュアンス。書類や下書きに。"}
    ],
    "yourTurn": {"ja":"スライドは自分がやるから、資料集めを頼みたいと伝えよう","en":"I'll handle the slides if you can pull together the research."}
  },
  {"id":"b4-morning-sketch","band":4,"scene":"station","title":"The Morning Sketch","titleJa":"朝の電車のスケッチ","situation":"電車が遅延中の朝の駅。毎朝見かける人が話しかけてきた。","cast":[{"name":"Nora","role":"いつもの乗客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Ugh, another delay. This is, like, the third time this week.","ja":"うわ、また遅延。今週これで3回目くらいだよね。"},
      {"s":1,"en":"I know, right? I'm gonna be late for class again.","ja":"ほんとそれ。また授業に遅れそう。","key":true},
      {"s":0,"en":"You're always on the 7:40, aren't you? Second car, by the door.","ja":"いつも7時40分のに乗ってるよね？2両目のドアのところ。"},
      {"s":1,"en":"Yeah! Wait, how do you know that?","ja":"そう！え、なんで知ってるの？","fx":"surprise"},
      {"s":0,"en":"Okay, this is gonna sound weird, but... I kind of sketch people on the train.","ja":"えっと、変に聞こえるかもだけど…電車で人をスケッチしてるんだ。","key":true},
      {"s":1,"en":"No way. Can I see? Am I in there?","ja":"うそ。見せて？僕もいる？"},
      {"s":0,"en":"Here. This is you. You nod off right after Central Station. Every single day.","ja":"はい、これがあなた。セントラル駅を過ぎるとすぐウトウト。毎日ね。","key":true,"fx":"laugh"},
      {"s":1,"en":"Oh my gosh, my mouth is wide open! Honestly, it's kind of amazing, though.","ja":"うわ、口あいてる！でも正直、ちょっとすごいかも。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I know, right?","ja":"ほんとそれ！／だよね！","note":"相手の不満や感想に強く共感するリアクション。"},
      {"en":"This is gonna sound weird, but ~","ja":"変に聞こえるかもだけど〜","note":"言いにくい話や意外な告白の前置き。"},
      {"en":"nod off","ja":"うとうとする／寝落ちする","note":"電車や授業でつい眠ってしまう感じの句動詞。"}
    ],
    "yourTurn": {"ja":"このスケッチの写真を撮ってもいいか聞いてみよう","en":"Would you mind if I took a picture of this? I kind of love it."}
  },
  {"id":"b4-club-fair-trap","band":4,"scene":"campus","title":"The Club Fair Trap","titleJa":"サークル勧誘のワナ","situation":"新歓のサークル紹介。先輩がやたら熱心に勧誘してくる。","cast":[{"name":"Jake","role":"サークルの先輩","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hey! You look like someone who'd be into competitive picnicking.","ja":"ねえ！競技ピクニックとか好きそうな顔してるね！"},
      {"s":1,"en":"Competitive... picnicking? Is that, like, a real thing?","ja":"競技…ピクニック？それって本当にあるの？","fx":"surprise"},
      {"s":0,"en":"Totally. We set up blankets, judge sandwiches, and race to pack up.","ja":"もちろん。シートを広げて、サンドイッチを審査して、片付けの速さを競うんだ。"},
      {"s":1,"en":"Okay, I mean, that actually sounds kind of fun.","ja":"そっか、っていうか、意外とちょっと楽しそう。"},
      {"s":0,"en":"Right? Just sign up here. Name and email.","ja":"でしょ？ここに登録して。名前とメールね。","key":true},
      {"s":1,"en":"Sure, I'll check it out. No promises, though.","ja":"いいよ、ちょっとのぞいてみる。約束はできないけど。","key":true},
      {"s":0,"en":"Awesome! And congrats, you're our new president!","ja":"最高！そしておめでとう、君が新部長だ！","fx":"cheer"},
      {"s":1,"en":"Wait, what? How many members do you have?","ja":"え、何？部員って何人いるの？","fx":"surprise"},
      {"s":0,"en":"Counting you? Two. And I'm graduating next month.","ja":"君を入れて？2人。しかも僕は来月卒業。","fx":"laugh"},
      {"s":1,"en":"Oh, come on! You totally set me up!","ja":"ちょっと！完全にはめたでしょ！","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"sign up (for ~)","ja":"（〜に）登録する／申し込む","note":"サークル、講座、アプリ登録など幅広く使う。"},
      {"en":"I'll check it out.","ja":"ちょっと見てみるね。","note":"軽く興味を示す言い方。参加の約束ほど重くない。"},
      {"en":"You set me up!","ja":"はめたでしょ！","note":"set up は「準備する」のほか「わなにかける」も。"}
    ],
    "yourTurn": {"ja":"部長は無理だけど、ふつうの部員ならやると伝えよう","en":"I'm not really president material, but I could sign up as a regular member."}
  },
  {"id":"b4-nervous-dentist","band":4,"scene":"clinic","title":"The Nervous Guy","titleJa":"待合室の緊張","situation":"歯医者の待合室。隣の男性がひどく緊張している。","cast":[{"name":"Leo","role":"隣の男性","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Sorry, is it just me, or is it really hot in here?","ja":"すみません、気のせいかな、ここすごく暑くないですか？","key":true},
      {"s":1,"en":"Uh, it's kind of cold, actually. Are you okay?","ja":"えっと、むしろちょっと寒いくらい。大丈夫ですか？"},
      {"s":0,"en":"Not really. Today's a big day, and I'm totally freaking out.","ja":"あんまり。今日は大事な日で、もう完全にテンパってて。"},
      {"s":1,"en":"I get it. Just take a deep breath. You'll get through it.","ja":"わかります。深呼吸して。きっと乗り切れますよ。","key":true},
      {"s":0,"en":"Thanks. So what are you in for?","ja":"ありがとう。で、今日は何の治療ですか？"},
      {"s":1,"en":"Just a filling. Honestly, I'm kind of nervous, too.","ja":"詰め物だけ。正直、私もちょっと緊張してて。"},
      {"s":0,"en":"Oh, I know. You're my eleven o'clock.","ja":"ああ、知ってます。11時の方ですよね。"},
      {"s":1,"en":"Wait, hold on. You're the dentist?!","ja":"待って、ちょっと。あなたが歯医者さん？！","fx":"surprise"},
      {"s":0,"en":"Yep. First day. We'll get through it together, right?","ja":"そう。今日が初日。一緒に乗り切りましょうね？","fx":"laugh"},
      {"s":1,"en":"Okay, now I'm the one freaking out.","ja":"よし、今度は私がテンパる番だ。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"Is it just me, or ~?","ja":"気のせいかな、〜じゃない？","note":"自分だけの感覚か確かめつつ話しかける定番。"},
      {"en":"get through ~","ja":"〜を乗り切る","note":"つらい場面の励ましに。You'll get through it."},
      {"en":"freak out","ja":"パニックになる／テンパる","note":"強い緊張や動揺を表すカジュアルな句動詞。"}
    ],
    "yourTurn": {"ja":"予約を来週に延ばせないか、冗談っぽく聞いてみよう","en":"Is it too late to push my appointment back to next week? Kidding. Kind of."}
  },
  {"id":"b4-stuck-elevator","band":4,"scene":"hotel","title":"Stuck Between Floors","titleJa":"止まったエレベーター","situation":"友人の結婚式があるホテル。エレベーターが途中で止まった。","cast":[{"name":"Ryan","role":"結婚式の招待客","voice":"m"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Uh-oh. Did we just stop?","ja":"あれ。今止まった？","fx":"surprise"},
      {"s":1,"en":"Okay, no panicking. It'll start back up in a sec.","ja":"よし、パニックはなし。すぐまた動き出すって。"},
      {"s":0,"en":"Right. So, uh, you here for the wedding too?","ja":"だよね。で、えっと、君も結婚式？"},
      {"s":1,"en":"Yep. Are you on the bride's side or the groom's?","ja":"うん。新婦側？それとも新郎側？"},
      {"s":0,"en":"Bride's. We kind of... used to go out.","ja":"新婦側。実は…昔付き合ってたんだ。","key":true},
      {"s":1,"en":"Oh. Awkward. I mean, me too. Back in college.","ja":"え、気まずっ。っていうか、僕も。大学のころ。","key":true,"fx":"surprise"},
      {"s":0,"en":"No way. Wait, are you the guy who wrote her a song?","ja":"うそだろ。待って、彼女に歌を作ったやつ？","fx":"laugh"},
      {"s":1,"en":"Ugh, she told you about that? Okay, it was a phase.","ja":"うわ、その話聞いてるの？まあ、そういう時期だったんだよ。"},
      {"s":0,"en":"Oh, we're moving! Let's sit together. We'll need each other.","ja":"お、動いた！一緒に座ろう。お互い必要になるぞ。","fx":"cheer"},
      {"s":1,"en":"Ha, deal. Let's stick together.","ja":"はは、決まり。離れずにいよう。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"go out (with ~)","ja":"（〜と）付き合う","note":"恋人関係のこと。used to go out で「昔付き合ってた」。"},
      {"en":"Awkward.","ja":"気まずっ。","note":"気まずさを一言で笑いに変えるリアクション。"},
      {"en":"stick together","ja":"一緒に行動する／団結する","note":"心細い場面で「離れずにいよう」と言う句動詞。"}
    ],
    "yourTurn": {"ja":"スピーチで歌の話を出されないか心配だと伝えよう","en":"I just hope nobody brings up the song in their speech."}
  },
  {"id":"b4-last-copy","band":4,"scene":"shop","title":"The Last Copy","titleJa":"最後の一枚","situation":"レコード店。最後の一枚に、隣の人も手を伸ばした。","cast":[{"name":"Sam","role":"レコード店の客","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Oh, sorry! Were you going for that one too?","ja":"あ、ごめん！君もそれ取ろうとしてた？","fx":"surprise"},
      {"s":1,"en":"Yeah, but go ahead. You were first.","ja":"うん、でもどうぞ。そっちが先だったし。"},
      {"s":0,"en":"Nah, you take it. Wait, are you a big fan?","ja":"いや、どうぞ。てか、けっこうファン？"},
      {"s":1,"en":"Kind of? Honestly, I didn't love it at first, but it really grew on me.","ja":"まあね？正直、最初はそこまでだったけど、だんだん好きになったんだ。","key":true},
      {"s":0,"en":"Same! Except the drum solo on track three. That's a bit much.","ja":"わかる！でも3曲目のドラムソロだけは。あれはちょっとやりすぎ。","key":true},
      {"s":1,"en":"Right? I always skip it. Okay, so how do we figure this out?","ja":"でしょ？いつも飛ばしてる。で、これどうやって決める？","key":true},
      {"s":0,"en":"Joint custody. I get it on weekdays, you get weekends.","ja":"共同親権だね。平日は僕、週末は君。","fx":"laugh"},
      {"s":1,"en":"Ha! Deal. But I'm picking it up first.","ja":"はは！決まり。でも先に持って帰るのは私ね。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"~ grew on me.","ja":"だんだん〜が好きになった","note":"最初は微妙→好きに。音楽や食べ物の感想に。"},
      {"en":"That's a bit much.","ja":"ちょっとやりすぎ／くどい","note":"否定的な意見をやわらかく言える便利な一言。"},
      {"en":"figure ~ out","ja":"〜を考えて解決する","note":"どうするか一緒に決めたいときの句動詞。"}
    ],
    "yourTurn": {"ja":"いっそ今週末、一緒に聴こうと誘ってみよう","en":"Or, I mean, we could just listen to it together this weekend. What do you think?"}
  },
  {"id":"b5-seat-swap-deal","band":5,"scene":"airport","title":"The Seat Swap Deal","titleJa":"座席交換の交渉","situation":"搭乗口で、見知らぬ人に席の交換を頼まれた。","cast":[{"name":"Traveler","role":"乗客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hi, sorry to bother you. Any chance you'd switch seats with me?","ja":"すみません、お邪魔して。もしかして席を替わってもらえたりしませんか？","key":true},
      {"s":1,"en":"Oh, um, where are you sitting?","ja":"あ、えっと、どちらの席ですか？"},
      {"s":0,"en":"Middle seat, row forty-two. Right by the restroom.","ja":"42列の真ん中です。トイレのすぐ横。"},
      {"s":1,"en":"Ah, I'd love to help, but I kind of booked this window seat months ago.","ja":"ああ、力になりたいんですけど、この窓側、何か月も前に取ったんですよね。","key":true},
      {"s":0,"en":"Totally get it. What if I threw in my snack box?","ja":"ですよね。じゃあ、私のお菓子ボックスもつけたら？"},
      {"s":1,"en":"Ha, tempting... but I think I'm gonna have to pass.","ja":"はは、心が揺れるけど…今回はやめておきます。","key":true},
      {"s":0,"en":"Okay, last offer. My husband's the pilot. He could show you the cockpit.","ja":"じゃあ最後の提案。夫が機長なの。コックピットを見せてくれるかも。","fx":"surprise"},
      {"s":1,"en":"...You know what? Middle seat sounds great. Deal.","ja":"…あの、真ん中の席、最高ですね。交渉成立。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Any chance you'd ~?","ja":"〜してもらえたりしませんか？","note":"可能性を聞く形で、相手が断りやすい控えめな頼み方。"},
      {"en":"I'd love to help, but ~","ja":"力になりたいけど〜","note":"まず好意を示してから断ると角が立たない。"},
      {"en":"I'm gonna have to pass.","ja":"今回はやめておきます","note":"have toで「残念ながら」感が出る丁寧な辞退。"}
    ],
    "yourTurn": {"ja":"席は替われないけど、着いたら荷物を下ろすのを手伝うと申し出よう","en":"I can't really switch, but I'd be happy to help with your bag when we land."}
  },
  {"id":"b5-forty-minutes-late","band":5,"scene":"restaurant","title":"Forty Minutes Late","titleJa":"40分の大遅刻","situation":"友達との夕食に40分遅刻。どう謝る？","cast":[{"name":"Sara","role":"友達","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Sara, I'm so sorry. I totally lost track of time.","ja":"サラ、本当にごめん。完全に時間を忘れてた。","key":true,"fx":"rush"},
      {"s":0,"en":"Forty minutes, though. I already ate half the bread.","ja":"でも40分だよ。パン、もう半分食べちゃった。"},
      {"s":1,"en":"That's on me. No excuses. Dinner's on me tonight, okay?","ja":"完全に俺が悪い。言い訳しない。今夜はおごらせて。","key":true},
      {"s":0,"en":"Hmm. Even dessert?","ja":"ふーん。デザートも？"},
      {"s":1,"en":"Even dessert. Whatever you want.","ja":"デザートも。好きなもの何でも。"},
      {"s":0,"en":"Okay, apology accepted. Honestly, I was kind of late too.","ja":"よし、許してあげる。正直、私もちょっと遅れたんだけどね。","fx":"laugh"},
      {"s":1,"en":"Wait, how late?","ja":"え、どれくらい？","fx":"surprise"},
      {"s":0,"en":"Like, thirty-five minutes. I just got here first by luck.","ja":"35分くらい。たまたま先に着いただけ。"},
      {"s":1,"en":"So I'm paying for everything... and you were late too?","ja":"じゃあ俺が全部払うのに…そっちも遅刻してたってこと？"},
      {"s":0,"en":"A deal's a deal. I'll start with the chocolate cake.","ja":"約束は約束。まずはチョコケーキからね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I lost track of time.","ja":"時間を忘れてた","note":"夢中で時間を見失った、という遅刻時の自然な言い方。"},
      {"en":"That's on me.","ja":"私のせいです","note":"言い訳せずに責任を認める、大人の謝り方。"},
      {"en":"Dinner's on me.","ja":"夕食はおごるよ","note":"同じon meでも「〜は私持ち」。文脈で判断しよう。"}
    ],
    "yourTurn": {"ja":"次は絶対に時間どおりに来ると約束しよう","en":"Next time, I promise I'll be on time. Like, actually on time."}
  },
  {"id":"b5-day-off-call","band":5,"scene":"phone","title":"The Day-Off Call","titleJa":"休日の電話","situation":"バイトが休みの日、店長から電話がかかってきた。","cast":[{"name":"Dan","role":"店長","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hey, it's Dan. Sorry to call on your day off.","ja":"やあ、ダンだけど。休みの日にごめんね。","fx":"ring"},
      {"s":1,"en":"Oh, hi. No worries. What's up?","ja":"あ、どうも。大丈夫です。どうしました？"},
      {"s":0,"en":"Rachel called in sick. Any way you could cover tonight?","ja":"レイチェルが病欠でさ。今夜入ってもらえたりしない？"},
      {"s":1,"en":"Ah, I wish I could, but I've got plans I can't really move.","ja":"ああ、できればそうしたいんですけど、ずらせない予定があって。","key":true},
      {"s":0,"en":"Totally understand. What about just two hours, like five to seven?","ja":"全然わかるよ。じゃあ2時間だけ、5時から7時とかは？"},
      {"s":1,"en":"Hmm, I could probably do that, as long as I can leave right at seven.","ja":"うーん、たぶん大丈夫です。7時ぴったりに上がれるなら。","key":true},
      {"s":0,"en":"You've got yourself a deal. Oh, and heads-up, a TV crew's filming us tonight.","ja":"交渉成立だ。あ、一応言っとくと、今夜テレビの撮影が入るんだ。","key":true},
      {"s":1,"en":"Wait, what? Okay, now I really need to fix my hair.","ja":"え、ちょっと待って？じゃあ髪、ちゃんとしなきゃ。","fx":"surprise"}
    ],
    "phrases": [
      {"en":"I wish I could, but ~","ja":"できればそうしたいけど〜","note":"残念な気持ちを込めた、やわらかい断りの定番。"},
      {"en":"as long as ~","ja":"〜なら（いいよ）","note":"条件をつけて引き受ける。軽い交渉に便利。"},
      {"en":"Heads-up, ~","ja":"先に言っておくと〜","note":"事前に知らせておきたい情報の前置き。"}
    ],
    "yourTurn": {"ja":"7時以降は無理だけど、来週の日曜なら入れると提案しよう","en":"I can't stay past seven, but I could take a shift next Sunday if that helps."}
  },
  {"id":"b5-flea-market-haggle","band":5,"scene":"street","title":"Haggling at the Flea Market","titleJa":"フリマで値切る","situation":"週末のフリーマーケット。古いカメラに一目ぼれ。","cast":[{"name":"Seller","role":"売り手","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Hi, how much are you asking for this camera?","ja":"こんにちは、このカメラはおいくらですか？"},
      {"s":0,"en":"That one's a classic. Eighty bucks.","ja":"それは名機だよ。80ドル。"},
      {"s":1,"en":"Hmm, that's a little out of my budget. Would you take fifty?","ja":"うーん、ちょっと予算オーバーで。50ドルでどうですか？","key":true},
      {"s":0,"en":"Fifty? Come on, it still works perfectly.","ja":"50？勘弁してよ、まだ完璧に動くんだから。"},
      {"s":1,"en":"I hear you. How about sixty if you throw in the strap?","ja":"わかります。じゃあ、ストラップもつけて60ドルでどうでしょう？","key":true},
      {"s":0,"en":"Sixty-five and you've got a deal.","ja":"65ドルなら売るよ。"},
      {"s":1,"en":"Deal. Wait... is that my grandpa's name on the back?","ja":"決まり。…待って、裏に書いてあるの、おじいちゃんの名前？","fx":"surprise"},
      {"s":0,"en":"Huh. Some guy sold it to me last week. Said it was junk.","ja":"へえ。先週ある人が売りに来たんだ。ガラクタだって言ってたよ。"},
      {"s":1,"en":"Okay, so... any chance I could get a family discount?","ja":"じゃあ…家族割とかって、ないですかね？","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"That's a little out of my budget.","ja":"ちょっと予算オーバーです","note":"高い！と責めずに、自分の事情として伝える言い方。"},
      {"en":"Would you take ~?","ja":"〜でどうですか？","note":"売り手に希望額を出す、値段交渉の定番。"},
      {"en":"I hear you.","ja":"おっしゃることはわかります","note":"相手を受け止めてから切り返す、交渉のクッション。"}
    ],
    "yourTurn": {"ja":"今すぐ現金で払うから60ドルにしてと頼もう","en":"If I pay cash right now, could you do sixty?"}
  },
  {"id":"b5-not-a-huge-deal","band":5,"scene":"hotel","title":"Not a Huge Deal, But...","titleJa":"遠回しな苦情","situation":"深夜のホテル。隣の部屋がうるさくて眠れない。","cast":[{"name":"Amy","role":"フロント係","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Front desk, this is Amy. How can I help?","ja":"フロントのエイミーです。どうされましたか？","fx":"ring"},
      {"s":1,"en":"Hi, sorry to bug you this late. It's probably not a huge deal, but...","ja":"夜分にすみません。たぶん大したことじゃないんですけど…","key":true},
      {"s":0,"en":"No, please, go ahead.","ja":"いえいえ、どうぞおっしゃってください。"},
      {"s":1,"en":"It's just that the room next door is kinda loud. Like, really loud.","ja":"ちょっと隣の部屋がうるさくて。なんていうか、かなり。","key":true},
      {"s":0,"en":"Oh no, I'm so sorry. That's the wedding party. They booked the whole floor.","ja":"大変申し訳ありません。結婚式のご一行で、フロアを貸し切っておられまして。"},
      {"s":1,"en":"Ah, that explains the singing.","ja":"ああ、だから歌声が。"},
      {"s":0,"en":"Actually, the groom just called. He's inviting all the neighbors to join.","ja":"実は今、新郎様からお電話があって。お隣の皆さまもぜひご一緒にと。","fx":"surprise"},
      {"s":1,"en":"Well... I guess if you can't beat 'em, join 'em.","ja":"まあ…勝てないなら、仲間に入るしかないか。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"Sorry to bug you (this late).","ja":"（夜分に）すみません","note":"bugは「煩わせる」。軽く声をかける前置き。"},
      {"en":"It's probably not a huge deal, but ~","ja":"大したことないかもですが〜","note":"苦情や頼みごとを和らげるクッション言葉。"},
      {"en":"If you can't beat 'em, join 'em.","ja":"勝てないなら仲間になれ","note":"抵抗をやめて乗っかる時の決まり文句。'emはthem。"}
    ],
    "yourTurn": {"ja":"できれば静かな部屋に移れないか聞こう","en":"Would it be possible to move to a quieter room, if there's one available?"}
  },
  {"id":"b5-too-fast-to-follow","band":5,"scene":"station","title":"Too Fast to Follow","titleJa":"早口すぎる案内","situation":"駅のアナウンスが聞き取れない。近くの人に聞いてみる。","cast":[{"name":"Grace","role":"駅の利用客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Sorry, what did that announcement just say?","ja":"すみません、今のアナウンス、何て言ってました？"},
      {"s":0,"en":"The 5:10's delayed, so grab the express on nine and switch at Elm Street.","ja":"5時10分のが遅れてるから、9番線の急行に乗ってエルム通りで乗り換え。","fx":"rush"},
      {"s":1,"en":"Sorry, you lost me after 'express.' Could you slow down a little?","ja":"すみません、「急行」のあとからわからなくて。少しゆっくりお願いできますか？","key":true},
      {"s":0,"en":"Oh, my bad. Express train. Track nine. Change at Elm. Easy.","ja":"あ、ごめん。急行。9番線。エルムで乗り換え。簡単でしょ。","key":true,"fx":"laugh"},
      {"s":1,"en":"Got it, thanks! I'm still getting used to how fast everyone talks here.","ja":"了解、ありがとう！ここのみんなの話す速さにまだ慣れてなくて。","key":true},
      {"s":0,"en":"Honestly, it's not you. I'm an auctioneer. Occupational hazard.","ja":"正直、あなたのせいじゃないよ。私、競売人なの。職業病ね。","fx":"surprise"},
      {"s":1,"en":"No way! Can you do the auction voice? Just a little?","ja":"うそ！競りの声、やってみて？ちょっとだけ！","fx":"laugh"},
      {"s":0,"en":"Track nine, do I hear nine? Going once, going twice... sold! Now run!","ja":"9番線、9番線はいかが？はい1回、2回…落札！さあ走って！","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Sorry, you lost me after ~.","ja":"〜のあたりからわからなくなって","note":"どこから聞き取れなかったか伝えると親切。"},
      {"en":"My bad.","ja":"ごめん、こっちのミス","note":"軽い謝罪。友達や気さくな場面で使う。"},
      {"en":"I'm still getting used to ~.","ja":"まだ〜に慣れていなくて","note":"聞き返す理由をやわらかく添えられる。"}
    ],
    "yourTurn": {"ja":"乗り換えの駅名をもう一度だけ確認しよう","en":"Sorry, just to double-check, I switch at Elm Street, right?"}
  },
  {"id":"b5-live-at-the-cafe","band":5,"scene":"cafe","title":"Live at the Cafe","titleJa":"まさかの生配信","situation":"満席のカフェ。大きなテーブルを一人で使っている人がいる。","cast":[{"name":"Zoe","role":"カフェの客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Sorry, mind if I grab this corner? Everything else is full.","ja":"すみません、この端っこ使ってもいい？ほかが全部埋まってて。","key":true},
      {"s":0,"en":"Oh! Um, I'm kinda in the middle of something...","ja":"あ！えっと、ちょっと今取り込み中で…","key":true},
      {"s":1,"en":"No worries, I'll be super quiet. I just need, like, twenty minutes.","ja":"大丈夫、すごく静かにしてるから。20分くらいでいいんだ。"},
      {"s":0,"en":"How about this? You can stay if you say hi to my chat.","ja":"じゃあこうしない？チャットにあいさつしてくれたらいいよ。"},
      {"s":1,"en":"Your... chat? Wait, are we live right now?","ja":"チャット…？待って、今ライブ中？","fx":"surprise"},
      {"s":0,"en":"Twelve thousand people are watching. Say hi!","ja":"1万2千人が見てるよ。あいさつして！","fx":"cheer"},
      {"s":1,"en":"Uh, hi, everyone. Sorry for crashing the stream.","ja":"えっと、みなさんこんにちは。配信に乱入しちゃってすみません。","fx":"laugh"},
      {"s":0,"en":"They love you. Now rate my latte art.","ja":"みんな君を気に入ってる。じゃあ私のラテアートを採点して。"},
      {"s":1,"en":"Hmm, I'd say it's... a solid seven? Maybe seven and a half?","ja":"うーん、まあ…7点ってとこかな？7.5点かも？","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"Mind if I ~?","ja":"〜してもいい？","note":"Do you mind if I ~? の短縮形。軽いお願いに。"},
      {"en":"I'm kinda in the middle of something.","ja":"ちょっと今取り込み中で","note":"やんわり断る・待ってもらうときの定番。"},
      {"en":"I'd say ~","ja":"〜ってとこかな","note":"断定を避けて、意見や評価をやわらかく言う。"}
    ],
    "yourTurn": {"ja":"配信に映りたくないので、画面の外に座ってもいいか聞こう","en":"Would it be okay if I sat out of frame? I'm kinda camera-shy."}
  },
  {"id":"b5-reply-all-oops","band":5,"scene":"office","title":"Reply-All Disaster","titleJa":"まさかの全員返信","situation":"インターン先で、友達宛ての猫画像を全員に返信してしまった。","cast":[{"name":"Ms. Hart","role":"上司","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Got a sec? It's about the email you sent this morning.","ja":"ちょっといい？今朝あなたが送ったメールのことなんだけど。"},
      {"s":1,"en":"Oh no. The cat one? I'm so sorry. That was meant for my friend.","ja":"うわ。猫のやつですよね？本当にすみません。友達に送るつもりで。","key":true,"fx":"sad"},
      {"s":0,"en":"It went to all two hundred people. Including the CEO.","ja":"200人全員に届いたのよ。社長も含めて。"},
      {"s":1,"en":"I completely understand if you're upset. It won't happen again, I promise.","ja":"お怒りはごもっともです。二度としません、約束します。","key":true},
      {"s":0,"en":"Well, here's the thing. The CEO replied.","ja":"それがね。社長が返信してきたの。"},
      {"s":1,"en":"Oh, man. Am I... in trouble?","ja":"うわ…僕、まずいですか？","fx":"sad"},
      {"s":0,"en":"He wants a new cat picture every Friday. You're officially in charge.","ja":"毎週金曜に新しい猫画像がほしいって。あなたが正式な担当よ。","fx":"laugh"},
      {"s":1,"en":"Wait, seriously? Okay, I think I can make that work.","ja":"え、本気ですか？わかりました、なんとかできると思います。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"That was meant for ~.","ja":"〜宛てのつもりだったんです","note":"誤送信や勘違いを説明するときの言い方。"},
      {"en":"I completely understand if ~.","ja":"〜でも当然だと思います","note":"相手の気持ちを先に受け止める、上手な謝罪。"},
      {"en":"I can make that work.","ja":"なんとかできます","note":"予定や条件を調整して引き受ける前向きな返事。"}
    ],
    "yourTurn": {"ja":"これからは送信前に必ず確認すると伝えて、もう一度謝ろう","en":"From now on, I'll double-check before I hit send. Again, really sorry about that."}
  },
  {"id":"b5-smoothie-pitch","band":5,"scene":"party","title":"The Smoothie Pitch","titleJa":"パーティーで勧誘","situation":"ホームパーティーで、怪しいビジネスに誘われた。","cast":[{"name":"Chad","role":"パーティーの客","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"So, real talk. Ever thought about being your own boss?","ja":"で、ぶっちゃけ。自分がボスになるって考えたことある？"},
      {"s":1,"en":"Uh, not really? I'm kinda just trying to pass my classes.","ja":"えっと、あんまり？今は単位を取るので精一杯で。"},
      {"s":0,"en":"Totally. That's why you need passive income. It's this smoothie thing...","ja":"わかる。だからこそ不労所得だよ。このスムージーのやつでさ…"},
      {"s":1,"en":"Ah, that's really nice of you, but I think I'm gonna pass.","ja":"ああ、声かけてくれてありがとう。でも、やめておくね。","key":true},
      {"s":0,"en":"Just hear me out. You buy fifty bottles, and...","ja":"とりあえず聞いて。まず50本買って…","fx":"rush"},
      {"s":1,"en":"Honestly, it's just not really my thing. But good luck with it!","ja":"正直、あんまり私向きじゃないんだ。でも頑張ってね！","key":true},
      {"s":0,"en":"Fair enough. Can I be honest? My mom talked me into this. I hate smoothies.","ja":"だよね。正直に言っていい？母さんに言いくるめられてさ。スムージー嫌いなんだ。","key":true,"fx":"laugh"},
      {"s":1,"en":"Oh no! Okay, let's go find you a soda instead.","ja":"えー！じゃあ、代わりにソーダ探しに行こう。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I think I'm gonna pass.","ja":"今回はやめておくね","note":"誘いをやわらかく断る。I think で角が立たない。"},
      {"en":"It's not really my thing.","ja":"あんまり私向きじゃない","note":"相手を否定せず、好みの問題として断る。"},
      {"en":"talk ~ into ...","ja":"〜を説得して…させる","note":"talk me into ~ で「言いくるめられて〜した」。"}
    ],
    "yourTurn": {"ja":"スムージーの話は終わりにして、話題を変えよう","en":"Okay, enough business talk. Have you tried the tacos yet? They're amazing."}
  },
  {"id":"b5-car-wash-shortcut","band":5,"scene":"taxi","title":"The Car Wash Shortcut","titleJa":"洗車場ショートカット","situation":"コンサートへ向かうタクシー。どうも遠回りしている気がする。","cast":[{"name":"Driver","role":"運転手","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Sorry, I could be wrong, but isn't the arena the other way?","ja":"すみません、勘違いかもしれないんですけど、会場って逆方向じゃないですか？","key":true},
      {"s":0,"en":"Yeah, the main road's closed. Big concert tonight.","ja":"ああ、大通りが通行止めでね。今夜大きなコンサートがあるんだ。"},
      {"s":1,"en":"That's actually where I'm headed. Any chance we'll make it by seven?","ja":"実はそれに行くんです。7時までに着けたりしますか？","key":true},
      {"s":0,"en":"Honestly? Not with this traffic. Unless... you trust me?","ja":"正直？この渋滞じゃ無理だね。ただし…俺を信じるなら？"},
      {"s":1,"en":"Um, I guess? I'd rather not do anything too crazy, though.","ja":"えっと、まあ？でも、あんまり無茶なことはしてほしくないかな。","key":true},
      {"s":0,"en":"Hold on tight. We're cutting through the car wash.","ja":"しっかりつかまって。洗車場を突っ切るよ。","fx":"rush"},
      {"s":1,"en":"The car wash?! Is that even allowed?","ja":"洗車場？！それって許されるの？","fx":"surprise"},
      {"s":0,"en":"My cousin owns it. And look, we made it! Six fifty-eight.","ja":"いとこの店だから。ほら、着いた！6時58分。","fx":"cheer"},
      {"s":1,"en":"Okay, that was amazing. Keep the change, seriously.","ja":"もう最高でした。おつりはどうぞ、本当に。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I could be wrong, but ~","ja":"間違ってたらごめんだけど〜","note":"相手の誤りを指摘する前のクッション言葉。"},
      {"en":"Any chance ~?","ja":"〜できたりします？","note":"可能性をたずねる、控えめなお願いや質問。"},
      {"en":"I'd rather not ~.","ja":"できれば〜したくない","note":"No より柔らかく、自分の希望を伝える。"}
    ],
    "yourTurn": {"ja":"帰りも10時ごろに迎えに来てもらえないか頼もう","en":"Would you be able to pick me up after the show? Say, ten-ish?"}
  },
  {"id":"b6-interview-glitch","band":6,"scene":"online","title":"Interview, Interrupted","titleJa":"途切れる面接","situation":"オンラインの採用面接。大事な場面で回線が乱れ始めた。","cast":[{"name":"Ms. Reed","role":"面接官","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"So, tell me about a time you handled a tough deadline.","ja":"では、厳しい締め切りを乗り越えた経験を教えてください。"},
      {"s":1,"en":"Sure. Last semester, I was leading a group project, and...","ja":"はい。前の学期にグループ課題のリーダーをしていて…"},
      {"s":0,"en":"Sorry, you're breaking up a little.","ja":"すみません、少し音声が途切れています。","fx":"ring"},
      {"s":1,"en":"Oh, sorry about that. Can you hear me okay now?","ja":"あ、失礼しました。今はちゃんと聞こえますか？","key":true},
      {"s":0,"en":"Yes, much better. Go ahead.","ja":"はい、よくなりました。どうぞ。"},
      {"s":1,"en":"Our deadline got moved up a week, so I broke the work into small tasks and checked in daily.","ja":"締め切りが1週間早まったので、作業を細かく分けて毎日進捗を確認しました。"},
      {"s":0,"en":"Nice. And how did it turn out?","ja":"いいですね。結果はどうでしたか？"},
      {"s":1,"en":"We finished a day early. Just to make sure I answered your question, was that the kind of example you wanted?","ja":"1日早く終わりました。質問の答えになっているか確認ですが、こういう例でよかったでしょうか？","key":true},
      {"s":0,"en":"That's perfect. By the way, your cat is on your keyboard.","ja":"完璧です。ところで、猫ちゃんがキーボードに乗っていますよ。","fx":"surprise"},
      {"s":1,"en":"Ah, that's my project manager. She's very hands-on.","ja":"ああ、うちのプロジェクトマネージャーです。かなり現場主義でして。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Can you hear me okay now?","ja":"今ちゃんと聞こえますか？","note":"オンラインで接続を確かめる定番のひと言。"},
      {"en":"You're breaking up.","ja":"声が途切れています","note":"通話で音声が途切れた時の決まり文句。"},
      {"en":"Just to make sure I answered your question, ~","ja":"質問の答えになっているか確認ですが〜","note":"面接で答えがずれていないか確かめられる。"}
    ],
    "yourTurn": {"ja":"質問の最後が聞き取れなかった。もう一度言ってもらおう","en":"Sorry, I missed the last part. Could you repeat the question?"}
  },
  {"id":"b6-sorry-to-cut-in","band":6,"scene":"meeting","title":"Sorry to Cut In","titleJa":"会議で割って入る","situation":"チーム会議。同僚が発表している数字が古い気がする。","cast":[{"name":"Mark","role":"同僚","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"So, based on these numbers, we're on track to launch in March.","ja":"この数字を見る限り、3月のリリースに向けて順調です。"},
      {"s":1,"en":"Sorry to cut in, Mark, but are those the latest numbers?","ja":"割り込んでごめん、マーク。それって最新の数字？","key":true},
      {"s":0,"en":"I think so. Why?","ja":"そのはずだけど。なんで？"},
      {"s":1,"en":"I might be wrong, but I thought sales updated them on Friday.","ja":"勘違いかもしれないけど、金曜に営業が更新してたと思う。","key":true},
      {"s":0,"en":"Oh, no. You're right. These are from last month.","ja":"うわ、本当だ。これ先月のだ。","fx":"surprise"},
      {"s":1,"en":"No worries. Want me to pull up the new ones?","ja":"大丈夫。新しいのを出そうか？"},
      {"s":0,"en":"Please. Okay... wait. We're actually ahead of schedule.","ja":"お願い。よし…あれ？実は予定より進んでる。","fx":"cheer"},
      {"s":1,"en":"So March might turn into February?","ja":"じゃあ3月が2月になるかも？"},
      {"s":0,"en":"Let's not get ahead of ourselves.","ja":"まあ、先走るのはやめておこう。","fx":"laugh"},
      {"s":1,"en":"Fair. Can we circle back to this after the budget update?","ja":"確かに。予算の報告のあとで、この件に戻ってもいい？","key":true}
    ],
    "phrases": [
      {"en":"Sorry to cut in, but ~","ja":"割り込んでごめん、でも〜","note":"会議で発言をさえぎる時の丁寧な前置き。"},
      {"en":"I might be wrong, but I thought ~","ja":"違ったらごめん、〜だと思ってた","note":"相手の間違いをやんわり指摘できる。"},
      {"en":"Can we circle back to ~?","ja":"〜の話に後で戻れる？","note":"会議で話題をいったん保留にする時の定番。"}
    ],
    "yourTurn": {"ja":"発言中の人を少しだけ遮って、一つ質問したいと伝えよう","en":"Sorry to interrupt, but could I ask a quick question?"}
  },
  {"id":"b6-slide-feedback","band":6,"scene":"office","title":"Be Honest About My Slides","titleJa":"資料に本音でひと言","situation":"同僚から明日のプレゼン資料に率直な感想を求められた。","cast":[{"name":"Lisa","role":"同僚","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hey, could you look over my slides for tomorrow? Be brutally honest.","ja":"ねえ、明日の資料を見てくれる？ズバッと正直にお願い。"},
      {"s":1,"en":"Sure. Overall, I really like the flow. It's easy to follow.","ja":"いいよ。全体的に流れがすごくいいね。わかりやすい。","key":true},
      {"s":0,"en":"But...?","ja":"でも…？"},
      {"s":1,"en":"One thing I'd consider is cutting slide six. It's a lot of text.","ja":"一つ考えてもいいかなと思うのは、6枚目を削ること。文字が多いかも。","key":true},
      {"s":0,"en":"Yeah, I had a feeling. What about the charts?","ja":"やっぱりね。グラフはどう？"},
      {"s":1,"en":"They're great. Maybe bump up the font so people in the back can read them.","ja":"すごくいい。後ろの人も読めるように、文字を少し大きくしてもいいかも。"},
      {"s":0,"en":"Good call. Thanks, seriously.","ja":"なるほどね。本当にありがとう。"},
      {"s":1,"en":"Anytime. Who's it for, anyway?","ja":"いつでも。ところで誰向けのプレゼン？"},
      {"s":0,"en":"The CEO. She asked for slide six specifically.","ja":"社長。6枚目は社長からの指定なの。","fx":"surprise"},
      {"s":1,"en":"Ah. In that case, slide six is a masterpiece.","ja":"あ。それなら6枚目は傑作だね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Overall, I really like ~.","ja":"全体的に〜がすごくいいね","note":"まず良い点から伝えるのがフィードバックの基本。"},
      {"en":"One thing I'd consider is ~.","ja":"一つ検討するとしたら〜かな","note":"改善点を押しつけずに提案できる言い方。"},
      {"en":"Good call.","ja":"いい判断だね／なるほど","note":"相手の提案や判断に同意する時の口語表現。"}
    ],
    "yourTurn": {"ja":"良い点を伝えてから、グラフの色を統一したらと提案しよう","en":"The charts look great. One thing I'd consider is making the colors a bit more consistent."}
  },
  {"id":"b6-just-to-clarify","band":6,"scene":"phone","title":"Just to Clarify","titleJa":"電話で確認する","situation":"取引先から急ぎの電話。依頼内容を正確に確認したい。","cast":[{"name":"Mr. Davis","role":"取引先","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hi, it's Tom Davis from Brightline. Got a minute?","ja":"もしもし、ブライトラインのトム・デイビスです。少しいいですか？","fx":"ring"},
      {"s":1,"en":"Of course, Mr. Davis. What can I do for you?","ja":"もちろんです、デイビスさん。どうされました？"},
      {"s":0,"en":"We need to move our order up. Can we get it by the fifteenth?","ja":"注文を前倒ししたいんです。15日までにもらえますか？"},
      {"s":1,"en":"Just to clarify, do you mean the full order, or just part of it?","ja":"確認ですが、注文全部ですか、それとも一部ですか？","key":true},
      {"s":0,"en":"Just the first two hundred units.","ja":"最初の200個だけです。"},
      {"s":1,"en":"Got it. So that's two hundred units by the fifteenth. Is that right?","ja":"承知しました。では、15日までに200個ということでよろしいですか？","key":true},
      {"s":0,"en":"Exactly. Is that doable?","ja":"その通り。いけますか？"},
      {"s":1,"en":"Let me check with our warehouse and get back to you by noon.","ja":"倉庫に確認して、正午までに折り返しご連絡します。","key":true},
      {"s":0,"en":"Great. Oh, and just so you know, the fifteenth is tomorrow.","ja":"助かります。あ、ちなみに15日って明日ですからね。","fx":"surprise"},
      {"s":1,"en":"Tomorrow? Then let me make that call right now.","ja":"明日ですか？では今すぐ電話します。","fx":"rush"}
    ],
    "phrases": [
      {"en":"Just to clarify, do you mean A or B?","ja":"確認ですが、AとBどちらですか？","note":"あいまいな依頼を選択肢で確かめる定番。"},
      {"en":"So that's ~. Is that right?","ja":"つまり〜ということで合っていますか？","note":"要点を言い直して認識をそろえる。"},
      {"en":"Let me get back to you.","ja":"折り返しご連絡します","note":"即答できない時に。期限も添えると親切。"}
    ],
    "yourTurn": {"ja":"納品先の住所が前回と同じか確認しよう","en":"Just to clarify, should we ship it to the same address as last time?"}
  },
  {"id":"b6-back-on-track","band":6,"scene":"campus","title":"Back on Track","titleJa":"話を本題に戻す","situation":"グループ課題の打ち合わせ。話がゲームに脱線して進まない。","cast":[{"name":"Jay","role":"クラスメイト","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"...and that's why this new Zelda is the best game ever made.","ja":"…だから今回のゼルダは史上最高のゲームなんだよ。"},
      {"s":1,"en":"Ha, fair enough. Hey, can we get back on track for a sec?","ja":"はは、なるほどね。ねえ、ちょっと本題に戻ってもいい？","key":true},
      {"s":0,"en":"Right, right. The presentation. Where were we?","ja":"そうだった。プレゼンね。どこまで話したっけ？"},
      {"s":1,"en":"We still need someone for the research part. Would you be up for that?","ja":"リサーチ担当がまだ決まってないの。やってもらえる？","key":true},
      {"s":0,"en":"Honestly, I'm swamped this week. Could I take the slides instead?","ja":"正直、今週は手一杯で。代わりにスライドでもいい？"},
      {"s":1,"en":"That works. So you'll handle the slides, and I'll do the research. Sound good?","ja":"いいよ。じゃあスライドはあなた、リサーチは私。それでいい？","key":true},
      {"s":0,"en":"Deal. When's it due again?","ja":"了解。締め切りいつだっけ？"},
      {"s":1,"en":"Next Friday, I think. Let me double-check... Wait. It's this Friday.","ja":"来週の金曜だと思う。確認するね…待って。今週の金曜だ。","fx":"surprise"},
      {"s":0,"en":"Okay. Zelda can wait.","ja":"よし。ゼルダは後回しだ。","fx":"rush"}
    ],
    "phrases": [
      {"en":"Can we get back on track?","ja":"本題に戻ってもいい？","note":"脱線した話を角を立てずに戻せる。"},
      {"en":"Would you be up for ~?","ja":"〜をやってもらえる？","note":"相手の意思を尊重しながら頼める言い方。"},
      {"en":"So you'll ~, and I'll ~. Sound good?","ja":"じゃあ君は〜、私は〜。それでいい？","note":"役割分担を最後に確認する定番の型。"}
    ],
    "yourTurn": {"ja":"次の打ち合わせを水曜の昼にしようと提案しよう","en":"Why don't we meet again on Wednesday at lunch? Does that work for you?"}
  },
  {"id":"b6-gate-networking","band":6,"scene":"airport","title":"The Stranger at Gate 12","titleJa":"搭乗口で人脈づくり","situation":"学会へ向かう搭乗口。隣の人と仕事の話が弾む。","cast":[{"name":"Dana","role":"隣の乗客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Is that a TechNext tote bag? Are you headed to the conference too?","ja":"それTechNextのトートバッグ？あなたも学会に行くの？"},
      {"s":1,"en":"I am! I'm presenting a poster on Friday. What brings you there?","ja":"そうなんです！金曜にポスター発表があって。あなたはどうして？","key":true},
      {"s":0,"en":"I'm giving a talk, but honestly, I'm mostly recruiting. What do you do?","ja":"講演もするけど、正直メインは採用活動。お仕事は？"},
      {"s":1,"en":"I'm a data analyst at a startup. Basically, I turn messy data into stuff people can actually use.","ja":"スタートアップでデータ分析をしています。簡単に言うと、ごちゃごちゃのデータを使える形にする仕事です。","key":true},
      {"s":0,"en":"Oh, I love that. We need way more people like you.","ja":"いいね。うちにはそういう人がもっと必要なの。"},
      {"s":1,"en":"Really? Would you mind if I reached out after the conference?","ja":"本当ですか？学会のあとでご連絡してもいいですか？","key":true},
      {"s":0,"en":"Not at all. Here's my card.","ja":"もちろん。はい、名刺。"},
      {"s":1,"en":"Wait... Dana Reyes? You're the keynote speaker!","ja":"え…デイナ・レイエス？基調講演の方じゃないですか！","fx":"surprise"},
      {"s":0,"en":"Guilty. Don't worry, I'm way less scary at the gate.","ja":"バレたか。大丈夫、搭乗口ではずっと怖くないから。","fx":"laugh"},
      {"s":1,"en":"Well, I'll definitely be in the front row.","ja":"じゃあ、絶対に最前列で聴きます。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"What brings you to ~?","ja":"〜にはどうして？","note":"来た理由を聞く定番。Why are you ~? より自然。"},
      {"en":"Basically, I ~.","ja":"簡単に言うと、〜しています","note":"自分の仕事を一言で説明する時の前置き。"},
      {"en":"Would you mind if I reached out?","ja":"後でご連絡してもいいですか？","note":"名刺交換の流れで。reach out = 連絡を取る。"}
    ],
    "yourTurn": {"ja":"相手の講演が何時からか聞いて、聴きに行きたいと伝えよう","en":"What time is your talk? I'd love to check it out."}
  },
  {"id":"b6-client-dinner","band":6,"scene":"restaurant","title":"Stalling for the Boss","titleJa":"上司の代わりに接待","situation":"取引先との会食。上司が遅れ、一人で相手をすることに。","cast":[{"name":"Mr. Grant","role":"取引先","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"So, where's Linda? I thought she was joining us.","ja":"で、リンダは？来ると思ってたけど。"},
      {"s":1,"en":"She's running a little behind, but she'll be here in ten minutes. Can I get you a drink?","ja":"少し遅れていますが、10分ほどで来ます。お飲み物はいかがですか？","key":true},
      {"s":0,"en":"Sure, a glass of red. So, between us, are prices going up next year?","ja":"じゃあ赤ワインを。ところで、ここだけの話、来年は値上げするの？"},
      {"s":1,"en":"Ah. That's a great question.","ja":"ああ…いいご質問ですね。","fx":"surprise"},
      {"s":0,"en":"I'm hearing ten percent. Is that right?","ja":"10%って聞いてるけど、本当？"},
      {"s":1,"en":"Honestly, I don't want to give you the wrong number. Let me check with Linda and follow up first thing tomorrow.","ja":"正直、間違った数字はお伝えしたくないんです。リンダに確認して、明日朝一でご連絡します。","key":true},
      {"s":0,"en":"Fair enough. I appreciate you not guessing.","ja":"なるほど。適当に答えないのはありがたいよ。"},
      {"s":1,"en":"Oh, that's Linda. She says... prices are actually going down three percent.","ja":"あ、リンダからです。えっと…実は3%値下げだそうです。","fx":"ring"},
      {"s":0,"en":"In that case, I'll have the steak.","ja":"それなら、ステーキをいただこうかな。","fx":"laugh"},
      {"s":1,"en":"Make it two. I think we're celebrating.","ja":"私も同じものを。今夜はお祝いですね。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"She's running a little behind.","ja":"少し遅れています","note":"late より柔らかく、遅れを角を立てずに伝える。"},
      {"en":"I don't want to give you the wrong number.","ja":"間違った数字はお伝えしたくないので","note":"即答を避けたい時の誠実な前置き。"},
      {"en":"I'll follow up first thing tomorrow.","ja":"明日朝一でご連絡します","note":"first thing = 朝一番に。仕事で頼れる一言。"}
    ],
    "yourTurn": {"ja":"上司が来るまで、相手の最近の仕事の様子を聞こう","en":"So, how have things been on your end lately?"}
  },
  {"id":"b6-mystery-shopper","band":6,"scene":"shop","title":"The Mystery Shopper","titleJa":"覆面調査の客","situation":"家電店でバイト中。レシートなしで返品したい客が来た。","cast":[{"name":"Mr. Hale","role":"客","voice":"m"},{"name":"You","role":"あなた（店員）","voice":"f"}],
    "lines": [
      {"s":0,"en":"These headphones died after two days. I want a refund. And no, no receipt.","ja":"このヘッドホン、2日で壊れた。返金してくれ。あ、レシートはないよ。"},
      {"s":1,"en":"I'm so sorry. That must be frustrating. Let's see what we can do.","ja":"申し訳ありません。本当にお困りですよね。何かできないか見てみましょう。","key":true},
      {"s":0,"en":"So that's a no?","ja":"つまり無理ってこと？"},
      {"s":1,"en":"Not at all. I can't do a cash refund without a receipt, but would you be open to an exchange?","ja":"いいえ。レシートがないと現金での返金はできませんが、交換ではいかがでしょうか？","key":true},
      {"s":0,"en":"Can I just talk to your manager?","ja":"店長と話せる？"},
      {"s":1,"en":"Of course. But I could look up your purchase first, if that helps.","ja":"もちろんです。ただ、先にご購入履歴をお調べすることもできますよ。"},
      {"s":0,"en":"Okay, I'll be honest. I'm the regional manager. This was a test.","ja":"わかった、正直に言おう。私はエリアマネージャーだ。これはテストだった。","fx":"surprise"},
      {"s":1,"en":"Wait, seriously? Did I pass?","ja":"え、本当ですか？合格ですか？"},
      {"s":0,"en":"With flying colors. One small note, though: try to smile more. You looked terrified.","ja":"文句なしだ。一つだけ言うと、もっと笑顔で。すごくおびえて見えたよ。","key":true,"fx":"cheer"},
      {"s":1,"en":"To be fair, you were pretty intimidating.","ja":"正直、かなり怖かったですから。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Let's see what we can do.","ja":"何かできないか見てみましょう","note":"断る前に、まず前向きな姿勢を見せる一言。"},
      {"en":"Would you be open to ~?","ja":"〜ではいかがでしょうか？","note":"代案を押しつけずに提案する丁寧な形。"},
      {"en":"One small note, though: ~","ja":"一つだけ言うと〜","note":"ほめた後に改善点を軽く伝える前置き。"}
    ],
    "yourTurn": {"ja":"同じモデルの新品とすぐ交換できると伝えよう","en":"I can swap them for a brand-new pair of the same model right now."}
  },
  {"id":"b6-surprise-toast","band":6,"scene":"party","title":"Wait, Me? A Toast?","titleJa":"突然の乾杯スピーチ","situation":"上司マリアの送別会。いきなりスピーチを振られた。","cast":[{"name":"Kevin","role":"同僚","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Okay, everyone! Our newest team member wants to say a few words!","ja":"はい、みんな注目！新人が一言話したいそうです！","fx":"cheer"},
      {"s":1,"en":"Wait, what? Me? Okay... I wasn't expecting this, but I'll keep it short.","ja":"え、何？私？えっと…予想外だけど、手短に話します。","key":true,"fx":"surprise"},
      {"s":0,"en":"Go for it!","ja":"いけいけ！"},
      {"s":1,"en":"On behalf of the whole team, thank you, Maria. You taught me how to run a meeting, and how to survive one.","ja":"チーム全員を代表して、ありがとう、マリア。会議の進め方も、会議の乗り切り方も教えてくれました。","key":true},
      {"s":0,"en":"So true!","ja":"ほんとそれ！","fx":"laugh"},
      {"s":1,"en":"We're really going to miss you. So, everyone, raise your glasses. Here's to Maria!","ja":"本当に寂しくなります。では皆さん、グラスを。マリアに乾杯！","key":true},
      {"s":0,"en":"To Maria! You know she's just moving upstairs, right? She's our new department head.","ja":"マリアに乾杯！…って、上の階に移るだけって知ってた？新しい部長だよ。"},
      {"s":1,"en":"Wait, so she's still my boss? Like, even more my boss?","ja":"え、じゃあまだ私の上司？しかも、もっと上の？","fx":"surprise"},
      {"s":0,"en":"Way more. Better make that toast count.","ja":"ずっと上。今のスピーチ、効いてるといいね。","fx":"laugh"},
      {"s":1,"en":"Quick add: Maria, you're the best. Please remember I said that.","ja":"一言追加です。マリア、最高です。今の言葉、覚えておいてくださいね。"}
    ],
    "phrases": [
      {"en":"I'll keep it short.","ja":"手短に話します","note":"急なスピーチの切り出しに便利。場も和む。"},
      {"en":"On behalf of ~,","ja":"〜を代表して","note":"チームとして感謝を伝える時の決まり文句。"},
      {"en":"Here's to ~!","ja":"〜に乾杯！","note":"乾杯の音頭。Cheers! の前に一言そえる。"}
    ],
    "yourTurn": {"ja":"マリアの新しい役職での成功を祈って乾杯しよう","en":"Here's to Maria and her new role. Good luck up there!"}
  },
  {"id":"b6-taxi-priorities","band":6,"scene":"taxi","title":"Which One First?","titleJa":"優先順位を確認","situation":"客先からの帰りのタクシー。上司が新しい仕事を頼んできた。","cast":[{"name":"Ms. Park","role":"上司","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Great meeting. Oh, could you also put together a competitor analysis by Friday?","ja":"打ち合わせ、よかったね。あ、競合分析も金曜までにまとめてくれる？"},
      {"s":1,"en":"Sure, happy to take it on. Just so I can prioritize, the Q3 report's also due Friday. Which one's more urgent?","ja":"はい、喜んで。優先順位をつけたいのですが、第3四半期の報告書も金曜締切なんです。どちらが急ぎですか？","key":true},
      {"s":0,"en":"Wait, who gave you the Q3 report?","ja":"待って、その報告書は誰に頼まれたの？"},
      {"s":1,"en":"Um... you did. Last Tuesday.","ja":"えっと…パクさんです。先週の火曜に。","fx":"laugh"},
      {"s":0,"en":"Oh no, I totally forgot. Okay, the analysis comes first.","ja":"しまった、すっかり忘れてた。じゃあ分析を優先で。","fx":"surprise"},
      {"s":1,"en":"Got it. Would it be okay if I pushed the report to next Wednesday?","ja":"わかりました。報告書は来週水曜に延ばしてもいいですか？","key":true},
      {"s":0,"en":"That works. Thanks for flagging it. Better now than Friday.","ja":"それでいいよ。言ってくれて助かった。金曜に気づくより、今でよかった。"},
      {"s":1,"en":"No problem. I'll send you a quick recap so we're on the same page.","ja":"とんでもないです。認識を合わせるために、簡単にまとめを送りますね。"},
      {"s":0,"en":"Perfect. And remind me not to give you anything else this week.","ja":"完璧。あと、今週はもう何も頼まないよう私に言ってね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Happy to take it on.","ja":"喜んで引き受けます","note":"仕事を前向きに受ける一言。take on = 引き受ける。"},
      {"en":"Just so I can prioritize, ~?","ja":"優先順位をつけたいので〜？","note":"仕事が重なった時に角を立てずに確認できる。"},
      {"en":"Would it be okay if I pushed ~ to ...?","ja":"〜を…に延ばしてもいいですか？","note":"push = 予定を後ろにずらす。締切交渉の定番。"}
    ],
    "yourTurn": {"ja":"木曜に分析の下書きを一度見てもらえるか聞こう","en":"Could I send you a rough draft on Thursday to get your thoughts?"}
  },
  {"id":"b7-love-that-for-me","band":7,"scene":"home","title":"Oh, Great. Love That.","titleJa":"皮肉に気づく","situation":"ルームメイトが帰宅。シンクには洗っていない皿の山。","cast":[{"name":"Sam","role":"ルームメイト","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Oh, great. Another mountain of dirty dishes. Just love that for me.","ja":"あー最高。また汚れた皿の山。ほんとうれしいなあ。"},
      {"s":1,"en":"Okay, I'm sensing a little sarcasm.","ja":"えっと、ちょっと皮肉っぽいのは伝わってる。","key":true},
      {"s":0,"en":"Wow, what gave it away?","ja":"へえ、なんでわかったの？","fx":"laugh"},
      {"s":1,"en":"My bad. I meant to do them last night, but I totally spaced.","ja":"ごめん。昨日の夜やるつもりだったのに、完全に忘れてた。","key":true},
      {"s":0,"en":"You said that exact thing on Monday.","ja":"月曜にもまったく同じこと言ってたよね。","fx":"sad"},
      {"s":1,"en":"Fair point. Tell you what. I'll do them right now, and I'll cook dinner tonight. Deal?","ja":"ごもっとも。じゃあこうしよう。今すぐ洗うし、今夜は僕が夕飯を作る。どう？","key":true},
      {"s":0,"en":"You're cooking? Now I'm actually worried.","ja":"あなたが料理？それはそれで本気で心配。","fx":"laugh"},
      {"s":1,"en":"Wow. Okay, okay. I'll order pizza instead.","ja":"ひどいな。わかったよ、ピザを頼む。"},
      {"s":0,"en":"Now we're talking. You're forgiven... for now.","ja":"そうこなくちゃ。許してあげる…今回はね。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"I'm sensing some sarcasm.","ja":"皮肉っぽいのは伝わってるよ","note":"皮肉への軽いツッコミ。冗談っぽく言うのがコツ。"},
      {"en":"I totally spaced.","ja":"すっかり忘れてた","note":"forgotよりくだけた口語。うっかり感が出る。"},
      {"en":"Tell you what, ~.","ja":"じゃあこうしよう、〜","note":"提案や埋め合わせを切り出す時の前置き。"}
    ],
    "yourTurn": {"ja":"埋め合わせに、今週のゴミ出しは全部やると申し出よう","en":"Tell you what, I'll take out the trash all week. We good?"}
  },
  {"id":"b7-talking-your-ear-off","band":7,"scene":"party","title":"Talking Your Ear Off","titleJa":"空気を読んで切り上げる","situation":"パーティーで初対面の人と話していたら、相手がそわそわし始めた。","cast":[{"name":"Mia","role":"パーティーの客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"...and that's why I think everyone should own at least a little crypto.","ja":"…だから誰でも少しは暗号資産を持つべきだと思うんだ。"},
      {"s":0,"en":"Wow. That's... a lot of information.","ja":"へえ。なんか…情報量がすごいね。"},
      {"s":1,"en":"Sorry, I've been talking your ear off, haven't I?","ja":"ごめん、ずっと一方的にしゃべってたよね？","key":true},
      {"s":0,"en":"No, no, it's fine! It's just... is that my friend over there?","ja":"ううん、大丈夫！ただ…あそこにいるの友達かな？"},
      {"s":1,"en":"Go ahead, I'll let you go. It was really nice chatting with you.","ja":"どうぞ、引き止めないよ。話せて楽しかった。","key":true},
      {"s":0,"en":"Wait, honestly? I'm not escaping you. I'm hiding from the guy in the red jacket.","ja":"待って、正直に言うね。あなたから逃げたいんじゃなくて、赤いジャケットの人から隠れてるの。","fx":"surprise"},
      {"s":1,"en":"The one heading this way right now?","ja":"今こっちに向かってきてる人？"},
      {"s":0,"en":"Yep. Quick, keep talking. Tell me more about crypto!","ja":"そう。早く、話を続けて。暗号資産の話をもっと聞かせて！","fx":"rush"},
      {"s":1,"en":"Oh, you're gonna regret saying that.","ja":"おっと、それ言ったこと後悔するよ。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I've been talking your ear off.","ja":"一方的にしゃべりすぎちゃった","note":"話しすぎたと気づいた時の自虐的なひと言。"},
      {"en":"I'll let you go.","ja":"引き止めないよ／この辺で","note":"相手を気づかって会話を終える定番。"},
      {"en":"That's... a lot.","ja":"それは…すごいね（引き気味）","note":"間があれば、ちょっと引いているサイン。"}
    ],
    "yourTurn": {"ja":"自分の話はこの辺にして、相手のことを聞こう","en":"Okay, enough about me. What about you? What do you do for fun?"}
  },
  {"id":"b7-acquired-taste","band":7,"scene":"restaurant","title":"It's... Interesting","titleJa":"微妙な感想を読む","situation":"お気に入りのラーメン店に友達を案内。でも反応が微妙…","cast":[{"name":"Leo","role":"友達","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"So? Best ramen in the city, right?","ja":"どう？街でいちばんのラーメンでしょ？"},
      {"s":0,"en":"Hmm. It's... interesting.","ja":"うーん。なんか…個性的だね。"},
      {"s":1,"en":"Interesting good, or interesting bad?","ja":"それっていい意味？悪い意味？","key":true},
      {"s":0,"en":"Okay, it's not really my thing. The broth is kind of heavy.","ja":"正直、好みじゃないかも。スープがちょっと重くて。"},
      {"s":1,"en":"No hard feelings. It's definitely an acquired taste.","ja":"気にしないで。確かにクセになるまで時間がかかる味だから。","key":true},
      {"s":0,"en":"I feel bad. You've been hyping this place up for weeks.","ja":"悪いな。何週間もこの店を推してたのに。","fx":"sad"},
      {"s":1,"en":"Trust me on this one. Try the yuzu shio. It's way lighter. If you hate it, dessert's on me.","ja":"ここは私を信じて。柚子塩を食べてみて。ずっとあっさりだから。嫌いだったらデザートおごる。","key":true},
      {"s":0,"en":"...Okay, wow. This is actually amazing.","ja":"…うわ、これは本当にうまい。","fx":"surprise"},
      {"s":1,"en":"Told you.","ja":"でしょ。","fx":"cheer"},
      {"s":0,"en":"Fine. But I'm still taking the free dessert.","ja":"わかった。でも無料のデザートはもらうからね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Interesting good, or interesting bad?","ja":"いい意味？悪い意味？","note":"あいまいな感想の本音を軽く聞き出せる。"},
      {"en":"It's an acquired taste.","ja":"慣れるとハマる味だよ","note":"好みが分かれる物をフォローする時に便利。"},
      {"en":"Trust me on this one.","ja":"ここは信じて","note":"説得のひと押し。自信のある提案に添える。"}
    ],
    "yourTurn": {"ja":"気に入らなかったら、次の店はあなたが選んでいいと伝えよう","en":"If you don't like it, you get to pick the place next time. Deal?"}
  },
  {"id":"b7-worth-a-shot","band":7,"scene":"airport","title":"Worth a Shot","titleJa":"ダメもとで頼む","situation":"乗り継ぎに間に合わなかった。窓口で今夜の便を頼みたい。","cast":[{"name":"Agent","role":"空港係員","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"I'm sorry, the next available seat is tomorrow at 9 a.m.","ja":"申し訳ありません、次に空いているのは明日の午前9時の便です。"},
      {"s":1,"en":"I totally get it, and I know it's a long shot, but is there anything tonight? Even standby?","ja":"事情はわかりますし、ダメもとなんですが、今夜の便はありませんか？キャンセル待ちでも。","key":true},
      {"s":0,"en":"Tonight's flight is fully booked, I'm afraid.","ja":"あいにく今夜の便は満席です。"},
      {"s":1,"en":"I understand. It's just that my sister's wedding is tomorrow morning, and I'm giving the speech.","ja":"わかりました。ただ、明日の朝は姉の結婚式で、私がスピーチをするんです。","fx":"sad"},
      {"s":0,"en":"Oh. So, no pressure, then.","ja":"あら。じゃあ全然プレッシャーないですね。","fx":"laugh"},
      {"s":1,"en":"None at all. I'd really appreciate anything you can do.","ja":"まったくです。何かしていただけたら本当に助かります。","key":true},
      {"s":0,"en":"Let me see... Okay. Someone just canceled. It's a middle seat in the last row.","ja":"確認しますね…あ、ちょうどキャンセルが出ました。最後列の真ん中の席です。"},
      {"s":1,"en":"Seriously? You just made my day.","ja":"本当ですか？おかげで最高の日になりました。","fx":"cheer","key":true},
      {"s":0,"en":"Don't thank me yet. It's right next to the restroom.","ja":"お礼はまだ早いですよ。トイレのすぐ隣です。"},
      {"s":1,"en":"I'll take it!","ja":"それでいいです！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I know it's a long shot, but ~","ja":"ダメもとなんですが〜","note":"無理を承知で頼む前置き。相手も応じやすい。"},
      {"en":"I'd really appreciate anything you can do.","ja":"何でもしていただけると助かります","note":"相手に任せつつ熱意を伝える頼み方。"},
      {"en":"You just made my day.","ja":"おかげで最高の日になった","note":"うれしさと感謝を大げさに伝える口語表現。"}
    ],
    "yourTurn": {"ja":"ダメもとで、通路側の席に変えられないか聞いてみよう","en":"I know it's a long shot, but is there any chance I could get an aisle seat?"}
  },
  {"id":"b7-sleep-on-it","band":7,"scene":"shop","title":"Sleep on It","titleJa":"衝動買いを止める","situation":"友達が高いスニーカーを即決しそう。何とか止めたい。","cast":[{"name":"Kai","role":"友達","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Okay, I'm doing it. Four hundred bucks, but look at them!","ja":"よし、買う。400ドルだけど、見てよこれ！","fx":"rush"},
      {"s":1,"en":"They're sick, no doubt. But do you need them, or do you just want them?","ja":"めっちゃかっこいいのは確か。でも必要なの？それとも欲しいだけ？","key":true},
      {"s":0,"en":"Is 'both' an option?","ja":"「両方」ってのはアリ？"},
      {"s":1,"en":"Just hear me out. Why don't you sleep on it? If you still want them tomorrow, they'll still be here.","ja":"ちょっと聞いて。一晩考えてみたら？明日も欲しかったら、まだここにあるよ。","key":true},
      {"s":0,"en":"And if they sell out?","ja":"売り切れたら？"},
      {"s":1,"en":"Then it just wasn't meant to be.","ja":"それは縁がなかったってこと。"},
      {"s":0,"en":"Says the person who bought three of the same hoodie last week.","ja":"先週同じパーカーを3枚買った人が言う？","fx":"laugh"},
      {"s":1,"en":"Okay, that's... fair. But those were on sale!","ja":"えっと…それはごもっとも。でもあれはセールだったし！","fx":"surprise"},
      {"s":0,"en":"Uh-huh. Pot, meet kettle.","ja":"はいはい。人のこと言えないね。"},
      {"s":1,"en":"Fine. We both sleep on it. Deal?","ja":"わかった。二人とも一晩考える。それでいい？","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Hear me out.","ja":"ちょっと最後まで聞いて","note":"説得の前に、話を聞いてもらうための一言。"},
      {"en":"Why don't you sleep on it?","ja":"一晩考えてみたら？","note":"即決を止める定番。押しつけ感が少ない。"},
      {"en":"Pot, meet kettle.","ja":"人のこと言えないでしょ","note":"相手も同じことをしている時の冗談まじりの返し。"}
    ],
    "yourTurn": {"ja":"来週もう一度見に来て、それでも欲しければ買おうと提案しよう","en":"Why don't we come back next week? If you still love them, go for it."}
  },
  {"id":"b7-no-rush","band":7,"scene":"office","title":"No Rush (But Rush)","titleJa":"「急ぎじゃない」の本音","situation":"同僚から「急ぎじゃないけど」と資料の修正を頼まれた。","cast":[{"name":"Jen","role":"同僚","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Hey, could you update the client deck when you get a chance? No rush.","ja":"ねえ、手が空いたらクライアント用の資料を更新してくれる？急ぎじゃないから。"},
      {"s":1,"en":"Sure, I'll get to it later this week.","ja":"いいよ、今週中にやっておく。"},
      {"s":0,"en":"Great. Although... the client call is at three.","ja":"よかった。ただ…クライアントとの電話、3時なんだよね。"},
      {"s":1,"en":"Today? So when you say no rush, you mean drop everything?","ja":"今日の？じゃあ「急ぎじゃない」って、全部放り出してやれってこと？","key":true,"fx":"surprise"},
      {"s":0,"en":"I mean... it's a little rush-ish.","ja":"まあ…ちょっと急ぎっぽい感じ、かな。","fx":"laugh"},
      {"s":1,"en":"Got it. Reading between the lines, you need it by two.","ja":"了解。行間を読むと、2時までに必要ってことね。","key":true},
      {"s":0,"en":"One-thirty would be amazing. I owe you big time.","ja":"1時半だと最高。ほんと恩に着る。"},
      {"s":1,"en":"Okay, I'm on it. But next time, just say 'ASAP.' I won't bite.","ja":"わかった、すぐやる。でも次からは素直に「至急」って言って。怒ったりしないから。","key":true},
      {"s":0,"en":"Deal. Oh, and slide five has the wrong numbers. No rush.","ja":"了解。あ、あと5枚目の数字が間違ってる。急ぎじゃないけど。","fx":"rush"},
      {"s":1,"en":"Jen!","ja":"ジェン！","fx":"laugh"}
    ],
    "phrases": [
      {"en":"No rush.","ja":"急がなくていいよ","note":"実は急ぎのことも多い。締切は一応確認を。"},
      {"en":"Reading between the lines, ~","ja":"行間を読むと〜","note":"言外の意味を察した時に。軽い冗談にも使える。"},
      {"en":"I won't bite.","ja":"取って食ったりしないよ","note":"「遠慮しないで」をユーモラスに伝える。"}
    ],
    "yourTurn": {"ja":"次からは本当の締切を最初に教えてと、冗談っぽく頼もう","en":"Next time, just give me the real deadline. I promise I can handle it."}
  },
  {"id":"b7-great-minds","band":7,"scene":"meeting","title":"Great Minds Think Alike","titleJa":"手柄を取り返せ","situation":"会議で同僚が、あなたのアイデアを自分の案として発表した。","cast":[{"name":"Brad","role":"同僚","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"So, my big idea: we let fans vote on our next snack flavor. Total game changer, right?","ja":"僕の大きなアイデアはこれ。次のお菓子の味をファン投票で決める。画期的でしょ？"},
      {"s":1,"en":"Great minds think alike, huh? I pitched that exact idea in my email last Tuesday.","ja":"考えることは同じだね。それ、先週火曜のメールで私がまったく同じ提案をしたけど。","key":true},
      {"s":0,"en":"Oh, did you? I must've just... skimmed it.","ja":"あ、そうだっけ？たぶん…流し読みしちゃったのかな。"},
      {"s":1,"en":"No worries. But credit where credit's due. I've already mapped out a full plan.","ja":"気にしないで。でも手柄ははっきりさせておこう。もう計画も全部まとめてあるから。","key":true},
      {"s":0,"en":"Sure, sure. Well, whoever owns it presents to the CEO tomorrow. At seven a.m.","ja":"うん、もちろん。で、担当者は明日CEOに発表するんだって。朝7時に。"},
      {"s":1,"en":"Seven a.m.? Wow. You know what, Brad? It's all yours.","ja":"朝7時？うわ。ねえブラッド、やっぱり全部あなたの手柄でいいよ。","fx":"surprise"},
      {"s":0,"en":"No, no, no. It was your email. Credit where credit's due, right?","ja":"いやいやいや。君のメールだったでしょ。手柄は正当な人に、だよね？","fx":"laugh"},
      {"s":1,"en":"Funny how that works. Fine, but you're bringing the coffee.","ja":"ずいぶん都合がいいね。わかった、でもコーヒーはあなたの担当ね。","key":true},
      {"s":0,"en":"Deal. Large, extra shot?","ja":"了解。Lサイズでショット追加？","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Great minds think alike.","ja":"考えることは同じだね","note":"皮肉まじりに「それ私の案」とやんわり伝える。"},
      {"en":"Credit where credit's due.","ja":"手柄は正当な人に","note":"功績が誰のものか、角を立てずに示す決まり文句。"},
      {"en":"Funny how that works.","ja":"都合がいいもんだね","note":"相手の態度の変わりようを軽く皮肉る一言。"}
    ],
    "yourTurn": {"ja":"次からは会議で自分のアイデアを真っ先に発表すると、冗談っぽく言おう","en":"Next time, I'm pitching my ideas out loud before anyone can skim them."}
  },
  {"id":"b7-cozy-room","band":7,"scene":"hotel","title":"Cozy Means Tiny","titleJa":"遠回しな部屋紹介","situation":"ホテルのフロント。おすすめの部屋の説明がやけに遠回し。","cast":[{"name":"Clerk","role":"フロント係","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Good news! We have one room left. It's very cozy, with lots of character.","ja":"朗報です！1部屋だけ空いています。とても居心地がよくて、味わいのあるお部屋です。"},
      {"s":1,"en":"Cozy, huh? How cozy are we talking?","ja":"居心地がいい、ね。どのくらい「こぢんまり」なんですか？","key":true},
      {"s":0,"en":"Well, you can reach the bed from the door. Without stepping inside.","ja":"そうですね、ドアからベッドに手が届きます。中に入らなくても。"},
      {"s":1,"en":"And 'lots of character' means...?","ja":"で、「味わいがある」というのは…？","fx":"laugh"},
      {"s":0,"en":"The heater makes a little noise. Like a friendly ghost.","ja":"暖房が少し音を立てます。人なつっこいおばけみたいに。"},
      {"s":1,"en":"So, tiny and haunted. Got it. Anything with a view?","ja":"つまり、狭くておばけ付き。了解です。眺めのいい部屋は？","key":true},
      {"s":0,"en":"Yes! It has a lovely ocean view.","ja":"ございます！すてきなオーシャンビューです。","fx":"cheer"},
      {"s":1,"en":"Seriously? That's amazing!","ja":"本当ですか？最高！","fx":"surprise"},
      {"s":0,"en":"It's a painting of the ocean. A very nice one.","ja":"海の絵です。とても良い絵ですよ。"},
      {"s":1,"en":"Of course it is. You know what? I'll take it. You had me at 'friendly ghost.'","ja":"でしょうね。でもいいや、そこにします。「人なつっこいおばけ」の時点で決まりでした。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"How ~ are we talking?","ja":"どのくらい〜なの？","note":"あいまいな説明の「程度」を探る口語表現。"},
      {"en":"Of course it is.","ja":"まあ、そうでしょうね","note":"予想どおりのオチに対する軽い皮肉。"},
      {"en":"You had me at ~.","ja":"〜の時点で心は決まってた","note":"映画由来。その一言で心をつかまれた、の意。"}
    ],
    "yourTurn": {"ja":"「静かな部屋」とはどういう意味か、さりげなく確かめよう","en":"When you say 'quiet,' do you mean peaceful, or just far from everything?"}
  },
  {"id":"b7-guilt-trip","band":7,"scene":"phone","title":"The Guilt Trip Call","titleJa":"母の遠回しな電話","situation":"週末の夜、母から電話。どうも言葉にトゲがある。","cast":[{"name":"Mom","role":"母","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Oh, hi, honey. Don't worry, I know you're busy. Much too busy for your mother.","ja":"あら、もしもし。いいのよ、忙しいのはわかってる。母親にかまう暇もないくらいね。","fx":"ring"},
      {"s":1,"en":"Okay, Mom. Is this a guilt trip? Because it's totally working.","ja":"ちょっと母さん。それ罪悪感に訴えてる？完全に効いてるんだけど。","key":true,"fx":"laugh"},
      {"s":0,"en":"Me? Never. I just made your favorite curry. Enough for two. But it's just me, so...","ja":"私が？まさか。あなたの好きなカレーを作っただけ。二人分ね。でも私一人だし…"},
      {"s":1,"en":"Mom, I can take a hint. I'll come over next weekend. Promise.","ja":"母さん、言いたいことはわかったよ。来週末そっちに行く。約束する。","key":true},
      {"s":0,"en":"Next weekend? Oh, that's fine. I'll just freeze it. All alone.","ja":"来週末？ああ、いいのよ。冷凍しておくから。ひとりでね。","fx":"sad"},
      {"s":1,"en":"Alright, alright. Tomorrow, then. I'll make it up to you.","ja":"わかった、わかったよ。じゃあ明日。埋め合わせするから。","key":true},
      {"s":0,"en":"Actually, honey... why don't you open your front door?","ja":"実はね…玄関のドアを開けてみて。"},
      {"s":1,"en":"Wait. Are you outside my apartment right now?","ja":"待って。今、うちのアパートの前にいるの？","fx":"surprise"},
      {"s":0,"en":"With the curry. And it's still hot. Now let me in.","ja":"カレーと一緒にね。まだ温かいわよ。さあ、入れて。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Is this a guilt trip?","ja":"罪悪感に訴えてる？","note":"guilt trip = 相手に罪悪感を抱かせること。"},
      {"en":"I can take a hint.","ja":"言いたいことはわかったよ","note":"遠回しな要求やほのめかしを察した時の一言。"},
      {"en":"I'll make it up to you.","ja":"埋め合わせするから","note":"約束を守れなかった時などの定番フレーズ。"}
    ],
    "yourTurn": {"ja":"最近連絡しなかったことを謝って、もっと電話すると約束しよう","en":"Sorry I've been MIA lately. I'll be better about calling, I promise."}
  },
  {"id":"b7-speech-contest","band":7,"scene":"campus","title":"Just Sign Up Already","titleJa":"スピーチ大会に誘え","situation":"英語スピーチ大会。乗り気でない友達を何とか誘いたい。","cast":[{"name":"Kenta","role":"友達","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"A speech contest? In English? No way. I'd literally pass out on stage.","ja":"スピーチ大会？英語で？無理無理。ステージで本気で気絶する。"},
      {"s":1,"en":"Come on. What's the worst that could happen?","ja":"いいじゃん。最悪でも何が起きるっていうの？","key":true},
      {"s":0,"en":"I blank, someone films it, and it goes viral. Forever.","ja":"頭が真っ白になって、誰かに撮られて、バズる。永遠に。"},
      {"s":1,"en":"Okay, that's oddly specific. But first prize is a trip to Boston.","ja":"やけに具体的だね。でも優勝したらボストン旅行だよ。","fx":"laugh"},
      {"s":0,"en":"Wait, Boston? ...Okay, I'm listening.","ja":"え、ボストン？…よし、話を聞こうか。","fx":"surprise"},
      {"s":1,"en":"And you'd be kicking yourself if you didn't even try. I'll practice with you every day.","ja":"それに、挑戦もしなかったら絶対あとで後悔するよ。毎日練習に付き合うから。","key":true},
      {"s":0,"en":"Every day? You'd really do that?","ja":"毎日？本当にそこまでしてくれるの？"},
      {"s":1,"en":"Absolutely. I'm not taking no for an answer.","ja":"もちろん。嫌とは言わせないよ。","key":true},
      {"s":0,"en":"Fine. But only if you enter too.","ja":"わかったよ。でも君も出るならね。"},
      {"s":1,"en":"Way ahead of you. I signed us both up this morning.","ja":"とっくに。今朝、二人とも申し込んでおいたから。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"What's the worst that could happen?","ja":"最悪でも何が起きる？","note":"不安がる相手の背中を押す決まり文句。"},
      {"en":"You'd be kicking yourself.","ja":"絶対あとで後悔するよ","note":"kick oneself = 自分を責める。後悔を表す口語。"},
      {"en":"I'm not taking no for an answer.","ja":"嫌とは言わせないよ","note":"強めの誘い文句。笑顔で言うのがポイント。"}
    ],
    "yourTurn": {"ja":"まずは5分だけ一緒に練習してみようと提案しよう","en":"Let's just try five minutes of practice. If you hate it, we'll stop."}
  },
  {"id":"b8-dishes-and-truth","band":8,"scene":"home","title":"The Dishes Talk","titleJa":"皿洗いの話し合い","situation":"シェアハウス。ルームメイトの皿が毎日シンクに溜まっている。","cast":[{"name":"Maya","role":"ルームメイト","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hey, got a sec? There's something I've been meaning to bring up.","ja":"ねえ、ちょっといい？ずっと話そうと思ってたことがあって。","key":true},
      {"s":0,"en":"Uh-oh. That sounds serious.","ja":"うわ、なんか深刻そう。"},
      {"s":1,"en":"It's not a big deal, but the dishes have been piling up, and I feel like I'm the only one doing them.","ja":"大したことじゃないんだけど、皿が溜まってて、洗ってるのが僕だけな気がして。","key":true},
      {"s":0,"en":"Okay, that's fair. Honestly, things have been kind of a lot lately.","ja":"うん、それはそうだよね。正直、最近いろいろあって…","fx":"sad"},
      {"s":1,"en":"Wait, is everything okay?","ja":"待って、大丈夫？","fx":"surprise"},
      {"s":0,"en":"I lost my job last week. I didn't know how to tell you.","ja":"先週、仕事をクビになったの。どう言えばいいかわからなくて。"},
      {"s":1,"en":"Oh, Maya. I'm so sorry. Forget the dishes. Do you want to talk about it?","ja":"マヤ…大変だったね。皿のことはいいよ。話したい？","key":true},
      {"s":0,"en":"Yeah. Maybe over pizza? I'll do the dishes after. Promise.","ja":"うん。ピザでも食べながら？皿はあとで洗う。約束する。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"There's something I've been meaning to bring up.","ja":"ずっと話そうと思ってたことがあって。","note":"言いにくい話の前置き。いきなり責めずに切り出せる。"},
      {"en":"I feel like ~","ja":"〜な気がして","note":"「あなたは」ではなく自分の感じ方として伝えると角が立たない。"},
      {"en":"Do you want to talk about it?","ja":"話したい？","note":"相手のペースを尊重する寄り添いの一言。"}
    ],
    "yourTurn": {"ja":"マヤに「何か手伝えることがあったら言ってね」と伝えよう","en":"If there's anything I can do, just let me know."}
  },
  {"id":"b8-lisbon-gate-story","band":8,"scene":"party","title":"The Lisbon Gate Story","titleJa":"旅の失敗談","situation":"ホームパーティーで、旅の失敗談を披露することに。","cast":[{"name":"Jordan","role":"パーティーの客","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Okay, worst travel story. Go.","ja":"じゃあ、最悪の旅行エピソード。どうぞ。"},
      {"s":1,"en":"So get this. I'm in Lisbon, and I fall asleep at the gate.","ja":"聞いてよ。リスボンでさ、搭乗口で寝ちゃったの。","key":true},
      {"s":0,"en":"No way. Did you miss your flight?","ja":"うそ。乗り遅れたの？"},
      {"s":1,"en":"Wait, it gets worse. Some guy wakes me up and says my gate changed, so I sprint across the whole airport.","ja":"待って、ここからがひどいの。知らない人に起こされて「ゲート変わったよ」って。空港の端から端まで全力疾走。","key":true,"fx":"rush"},
      {"s":0,"en":"Let me guess. Wrong gate?","ja":"当ててみようか。違うゲートだった？"},
      {"s":1,"en":"Long story short, wrong gate, missed flight, eight hours on the floor.","ja":"要するに、ゲート違い、乗り遅れ、床で8時間。","key":true},
      {"s":0,"en":"Hold on. Lisbon, last April? Guy in a red hoodie?","ja":"ちょっと待って。リスボン、去年の4月？赤いパーカーの男？","fx":"surprise"},
      {"s":1,"en":"...How could you possibly know that?","ja":"…なんでそれを知ってるの？"},
      {"s":0,"en":"Because that was me. I read the screen wrong. I'm so sorry!","ja":"だってそれ、俺なんだ。表示を読み間違えた。本当にごめん！","fx":"laugh"},
      {"s":1,"en":"Unbelievable. You're buying me dinner. Forever.","ja":"信じられない。一生ご飯おごってもらうからね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"So get this.","ja":"聞いてよ。","note":"話の出だしで聞き手の注意をぐっと引く口語表現。"},
      {"en":"Wait, it gets worse.","ja":"待って、ここからがひどいの。","note":"話を盛り上げる定番。次の展開に期待させる。"},
      {"en":"Long story short, ~","ja":"要するに〜","note":"長い話を一気にまとめる。オチの直前に便利。"}
    ],
    "yourTurn": {"ja":"「信じられないと思うけど、本当にあった話なんだ」と前置きしよう","en":"You're not gonna believe this, but it actually happened."}
  },
  {"id":"b8-meeting-pushback","band":8,"scene":"meeting","title":"Respectfully, I Disagree","titleJa":"上手な反対意見","situation":"企画会議。上司の発売スケジュール案に不安がある。","cast":[{"name":"Ms. Chen","role":"上司","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"So we launch the app in March. Everyone on board?","ja":"じゃあアプリは3月リリースで。みんな賛成？"},
      {"s":1,"en":"I see where you're coming from, but I'm a little concerned about the timeline.","ja":"おっしゃることはわかるんですが、スケジュールが少し心配で。","key":true},
      {"s":0,"en":"Go on.","ja":"続けて。"},
      {"s":1,"en":"Testing alone takes six weeks. If we rush it, we risk a buggy launch and bad reviews.","ja":"テストだけで6週間かかります。急ぐとバグだらけのリリースで、悪いレビューがつくリスクがあります。"},
      {"s":0,"en":"Hmm. What would you suggest?","ja":"うーん。何か案は？"},
      {"s":1,"en":"What if we did a small beta in March and a full launch in April?","ja":"3月に小規模なベータ版、4月に正式リリースというのはどうでしょう？","key":true},
      {"s":0,"en":"That's... actually smart. Okay, it's your project now.","ja":"それは…なかなかいい案ね。じゃあ、これはあなたのプロジェクトよ。","fx":"surprise"},
      {"s":1,"en":"Wait, mine? I mean, I'd be happy to take the lead.","ja":"え、僕のですか？いや、喜んでリードします。","key":true},
      {"s":0,"en":"Great. Beta plan on my desk by Friday.","ja":"よし。ベータ計画は金曜までに提出してね。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I see where you're coming from, but ~","ja":"おっしゃることはわかりますが〜","note":"まず理解を示してから反対する、大人の切り出し。"},
      {"en":"What if we ~?","ja":"〜するのはどうでしょう？","note":"代案を押し付けずに提案できる便利な形。"},
      {"en":"I'd be happy to take the lead.","ja":"喜んでリードします。","note":"役割を前向きに引き受ける一言。"}
    ],
    "yourTurn": {"ja":"「その件は明日までにお返事してもいいですか」と伝えよう","en":"Could I get back to you on that by tomorrow?"}
  },
  {"id":"b8-happy-tears","band":8,"scene":"cafe","title":"Happy Tears?","titleJa":"まさかのうれし涙","situation":"カフェで待ち合わせた友達が、泣きはらした目で現れた。","cast":[{"name":"Leah","role":"友達","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"Hey... you okay? You look like you've been crying.","ja":"ねえ…大丈夫？泣いてたみたいだけど。"},
      {"s":0,"en":"It's the grad school thing. I got the email this morning.","ja":"大学院のこと。今朝メールが来て。","fx":"sad"},
      {"s":1,"en":"Oh no. I'm so sorry. That's really rough, and you worked so hard for it.","ja":"ああ…残念だったね。本当にきついよね、あんなに頑張ってたのに。","key":true},
      {"s":0,"en":"No, wait. I got in.","ja":"ちがうの、待って。受かったの。","fx":"surprise"},
      {"s":1,"en":"You... what? Then why the tears?","ja":"え…何？じゃあなんで泣いてるの？"},
      {"s":0,"en":"Because it's in Scotland, and I don't know if I'm ready to leave everything.","ja":"だってスコットランドなんだもん。全部置いていく覚悟ができてるかわからなくて。"},
      {"s":1,"en":"That makes total sense. It's okay to feel excited and scared at the same time.","ja":"それはすごくわかる。ワクワクと不安が同時にあっていいんだよ。","key":true},
      {"s":0,"en":"Thanks. I needed to hear that.","ja":"ありがとう。その言葉が聞きたかった。"},
      {"s":1,"en":"And for the record, I'm visiting. Scotland has castles.","ja":"あと言っとくけど、遊びに行くからね。スコットランドにはお城があるし。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"That's really rough.","ja":"それは本当にきついね。","note":"つらい話への共感。I'm sorry だけで終わらせない。"},
      {"en":"It's okay to feel ~","ja":"〜と感じても大丈夫だよ","note":"相手の感情をそのまま認める寄り添い表現。"},
      {"en":"for the record","ja":"言っておくけど","note":"念押しや宣言の前置き。冗談めかしても使える。"}
    ],
    "yourTurn": {"ja":"「決める前に、一緒にメリットとデメリットを書き出そうか」と提案しよう","en":"Want to make a pros and cons list together before you decide?"}
  },
  {"id":"b8-devils-advocate","band":8,"scene":"campus","title":"Devil's Advocate","titleJa":"ゼミで真剣討論","situation":"ゼミの討論。教授が「SNSは害しかない」と言い切った。","cast":[{"name":"Prof. Hill","role":"教授","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"Social media has done nothing but harm. Convince me otherwise.","ja":"SNSは害しかもたらしていない。違うと言うなら説得してみて。"},
      {"s":1,"en":"With all due respect, I'd push back on 'nothing but harm.'","ja":"失礼ですが、「害しかない」という点には反論させてください。","key":true},
      {"s":0,"en":"Interesting. On what grounds?","ja":"面白い。根拠は？"},
      {"s":1,"en":"Take my cousin. She found a support group online when no one around her understood her illness.","ja":"たとえば僕のいとこ。周りに病気を理解してくれる人がいなかったとき、ネットで支援グループを見つけたんです。"},
      {"s":0,"en":"One story isn't data.","ja":"一つの話はデータじゃないわ。"},
      {"s":1,"en":"Fair point. But studies show online communities reduce isolation for a lot of people. It cuts both ways.","ja":"ごもっともです。でも、オンラインのコミュニティが多くの人の孤立を減らすという研究もあります。良し悪し両面あるんです。","key":true},
      {"s":0,"en":"Excellent. Full disclosure, I don't believe a word I just said.","ja":"素晴らしい。正直に言うと、さっきの主張は一言も信じてないの。","fx":"surprise"},
      {"s":1,"en":"Wait, you were playing devil's advocate the whole time?","ja":"え、ずっとわざと反対の立場を取ってたんですか？","fx":"surprise"},
      {"s":0,"en":"Guilty. And you just earned the top participation grade.","ja":"その通り。そしてあなたは参加点で最高評価よ。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"With all due respect, I'd push back on ~","ja":"失礼ながら、〜には異論があります","note":"目上の人にも使える丁寧な反論の切り出し。"},
      {"en":"Fair point. But ~","ja":"ごもっとも。でも〜","note":"相手の指摘を認めてから自分の主張に戻る型。"},
      {"en":"It cuts both ways.","ja":"良し悪し両面ある。","note":"一方的な議論にバランスを持ち込む表現。"}
    ],
    "yourTurn": {"ja":"「その数字の出典を聞いてもいいですか」と丁寧に尋ねよう","en":"Do you mind if I ask where that number comes from?"}
  },
  {"id":"b8-last-ride","band":8,"scene":"taxi","title":"The Last Ride","titleJa":"最後の乗車","situation":"空港へ向かうタクシー。自動運転の話で運転手と議論に。","cast":[{"name":"Ray","role":"運転手","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"You see those robotaxis everywhere now? Gives me the creeps.","ja":"最近どこでも無人タクシーを見るだろ？ぞっとするよ。"},
      {"s":1,"en":"Really? Don't get me wrong, I get the concern, but aren't they statistically safer?","ja":"そう？誤解しないでね、不安はわかるけど、統計的には安全なんじゃない？","key":true},
      {"s":0,"en":"Statistically, sure. But can a computer tell when someone in the back's having a rough day?","ja":"統計上はな。でも後ろの客がつらい日を過ごしてるって、機械にわかるか？"},
      {"s":1,"en":"Huh. I hadn't thought of it that way.","ja":"へえ。そういうふうに考えたことなかった。","key":true},
      {"s":0,"en":"Twenty-two years I've been driving. Friday's my last shift. Company's going fully driverless.","ja":"22年運転してきた。金曜が最後のシフトだ。会社が完全無人化するんでね。","fx":"sad"},
      {"s":1,"en":"Wait, seriously? Twenty-two years... I can't even imagine.","ja":"え、本当に？22年も…想像もつかないよ。","key":true,"fx":"surprise"},
      {"s":0,"en":"Eh. My daughter says I should write a book. 'Confessions of a Cabbie.'","ja":"まあな。娘は本でも書けってさ。『タクシー運転手の告白』だと。","fx":"laugh"},
      {"s":1,"en":"Honestly? I'd read that. Save me a signed copy.","ja":"正直、それ読みたい。サイン本、一冊取っておいて。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"Don't get me wrong, ~","ja":"誤解しないでほしいんだけど〜","note":"反対意見の前に、相手への理解を示すクッション。"},
      {"en":"I hadn't thought of it that way.","ja":"そういうふうには考えたことなかった","note":"相手の視点を素直に認めると、議論が対立にならない。"},
      {"en":"I can't even imagine.","ja":"想像もつかないよ","note":"安易に「わかる」と言わず、相手の重さに寄り添う一言。"}
    ],
    "yourTurn": {"ja":"レイに「金曜が良い一日になりますように」と伝えよう","en":"I hope Friday's a good one. You've more than earned it."}
  },
  {"id":"b8-live-on-air","band":8,"scene":"online","title":"Live on the Podcast","titleJa":"ポッドキャスト生出演","situation":"友達の配信番組にゲスト出演。一番恥ずかしい話をすることに。","cast":[{"name":"Zoe","role":"ホスト","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"And we're live! So, my guest promised me his most embarrassing story. Go.","ja":"はい、生配信スタート！ゲストが一番恥ずかしい話をしてくれるそうです。どうぞ。","fx":"rush"},
      {"s":1,"en":"Okay, so picture this. First week in Boston, I'm on a packed subway, and I sneeze.","ja":"じゃあ想像してみて。ボストン一週目、満員の地下鉄で、くしゃみをしたんだ。","key":true},
      {"s":0,"en":"Uh-oh. Where's this going?","ja":"うわ。どうなるの？"},
      {"s":1,"en":"My fake front tooth flies out and lands in this guy's coffee. Like, right in it.","ja":"前歯の差し歯が飛んで、知らない人のコーヒーに入ったの。ど真ん中に。","fx":"surprise"},
      {"s":0,"en":"Stop. What did you do?","ja":"やめて。それでどうしたの？","fx":"laugh"},
      {"s":1,"en":"So he fishes it out, hands it back, and goes, 'Welcome to Boston.' To this day, I can't drink coffee on the subway.","ja":"その人がつまみ出して返してくれて「ボストンへようこそ」って。今でも地下鉄でコーヒーが飲めない。","key":true},
      {"s":0,"en":"Hold on. Someone in the chat just wrote, 'Dude, that was ME.'","ja":"待って。チャットに「おい、それ俺だよ」って書き込みが！","fx":"surprise"},
      {"s":1,"en":"No way! Coffee guy, if you're watching, the next latte's on me.","ja":"うそでしょ！コーヒーの人、見てたら次のラテおごります。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Okay, so picture this.","ja":"じゃあ、想像してみて","note":"話の導入で聞き手を場面に引き込む定番。"},
      {"en":"He goes, '~'","ja":"彼が「〜」って言うんだ","note":"話し言葉の go＝言う。現在形で語ると臨場感が出る。"},
      {"en":"To this day, ~","ja":"今でも〜","note":"昔の出来事が今も影響している、と話を締めるオチに。"}
    ],
    "yourTurn": {"ja":"話の山場の前に「ここからが面白いんだけど」と言おう","en":"And this is where it gets good."}
  },
  {"id":"b8-whose-idea","band":8,"scene":"office","title":"Whose Idea Was It?","titleJa":"誰のアイデア？","situation":"自分の企画を、同僚が会議で自分の案として発表した。","cast":[{"name":"Ethan","role":"同僚","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":1,"en":"Hey Ethan, got a minute? It's about this morning's meeting.","ja":"イーサン、ちょっといい？今朝の会議のことなんだけど。"},
      {"s":0,"en":"Sure. Went well, right? Dana loved the app idea.","ja":"いいよ。うまくいったよね？ダナ、アプリの案を気に入ってた。"},
      {"s":1,"en":"That's the thing. I might be misremembering, but I'm pretty sure that was my pitch from last month.","ja":"そこなんだけど。記憶違いかもしれないけど、あれ先月の私の企画だったと思うんだ。","key":true},
      {"s":0,"en":"Whoa. I wasn't trying to take credit, if that's what you're thinking.","ja":"おっと。手柄を横取りするつもりはなかったよ、もしそう思ってるなら。"},
      {"s":1,"en":"I'm not accusing you. I'd just appreciate it if my name came up next time.","ja":"責めてるわけじゃないの。ただ次は、私の名前を出してくれるとありがたい。","key":true},
      {"s":0,"en":"Actually, check your inbox. I emailed Dana an hour ago saying it was all you.","ja":"実はさ、受信箱見て。1時間前にダナに「全部君の案だ」ってメールしたんだ。","fx":"surprise"},
      {"s":1,"en":"Oh. Well, now I feel like a jerk.","ja":"あ…。うわ、なんか私が嫌なやつみたい。","fx":"laugh"},
      {"s":0,"en":"Don't. You were right to say something.","ja":"そんなことないよ。言ってくれてよかった。"},
      {"s":1,"en":"Thanks for being so cool about it. Next pitch, let's team up.","ja":"大人な対応してくれてありがとう。次の企画は一緒にやろう。","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"I might be misremembering, but ~","ja":"記憶違いかもしれないけど〜","note":"断定を避けて事実を指摘する、角の立たない前置き。"},
      {"en":"I'd appreciate it if ~","ja":"〜してもらえるとありがたい","note":"要望を丁寧に、でもはっきり伝える大人の言い方。"},
      {"en":"Thanks for being so cool about it.","ja":"大人な対応してくれてありがとう","note":"cool＝冷静で感じがいい。気まずさを和らげて締める。"}
    ],
    "yourTurn": {"ja":"イーサンに「決めつける前に聞くべきだった」と謝ろう","en":"Sorry, I should've asked you before assuming the worst."}
  },
  {"id":"b8-on-speaker","band":8,"scene":"phone","title":"You're on Speaker","titleJa":"まさかのスピーカー","situation":"兄から電話。両親が実家を売ると言い出したらしい。","cast":[{"name":"Sam","role":"兄","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Did you hear? Mom and Dad want to sell the house. I'm totally against it.","ja":"聞いた？母さんと父さん、家を売りたいって。俺は絶対反対だ。","fx":"ring"},
      {"s":1,"en":"Okay, let's not jump to conclusions. Did they say why?","ja":"ちょっと、早合点しないで。理由は言ってた？","key":true},
      {"s":0,"en":"Something about the stairs and Dad's knees. But that's where we grew up!","ja":"階段とか父さんの膝とか。でも俺たちが育った家だぞ！"},
      {"s":1,"en":"I get it, I'm attached to it too. But can we at least hear them out before we push back?","ja":"わかるよ、私も愛着ある。でも反対する前に、せめて話を聞かない？","key":true},
      {"s":0,"en":"So you're taking their side?","ja":"じゃあ、親の味方なわけ？"},
      {"s":1,"en":"It's not about sides. It's about what's best for them, not for us.","ja":"味方とかじゃないよ。私たちじゃなくて、二人にとって何が一番いいかだよ。","key":true},
      {"s":0,"en":"...Yeah. Okay. Also, heads-up, you're on speaker. They're right here.","ja":"…うん、そうだな。あと言っとくけど、スピーカーだから。二人ともここにいる。","fx":"surprise"},
      {"s":1,"en":"Sam! Hi, Mom. Hi, Dad. So... how's the knee?","ja":"サム！あ、お母さん、お父さん。えっと…膝の調子どう？","fx":"laugh"}
    ],
    "phrases": [
      {"en":"Let's not jump to conclusions.","ja":"早合点しないでおこう","note":"感情的になった相手を落ち着かせる定番の一言。"},
      {"en":"Can we at least hear them out?","ja":"せめて話を聞かない？","note":"hear ~ out＝最後まで聞く。at least で控えめな提案に。"},
      {"en":"It's not about ~. It's about ~.","ja":"〜の問題じゃなく、〜の問題だよ","note":"ずれた論点を、本当に大事な点へ引き戻す言い方。"}
    ],
    "yourTurn": {"ja":"両親に「二人の考えを順を追って聞かせて」と頼もう","en":"Okay, I'm listening. Walk me through what you're thinking."}
  },
  {"id":"b8-platform-confession","band":8,"scene":"station","title":"Platform Confession","titleJa":"ホームでの告白","situation":"帰省する友達を駅で見送り。発車直前に打ち明け話が。","cast":[{"name":"Leo","role":"友達","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Hey, before I go... I'm not coming back next semester.","ja":"なあ、行く前に…。来学期、戻ってこないんだ。","fx":"sad"},
      {"s":1,"en":"Wait, what? What happened?","ja":"え、何？どうしたの？","fx":"surprise"},
      {"s":0,"en":"I failed two classes. I've been faking it all year. I didn't want anyone to know.","ja":"2科目落とした。1年ずっと平気なふりしてた。誰にも知られたくなかった。"},
      {"s":1,"en":"Leo, that must've been so hard to carry alone.","ja":"レオ、一人で抱えるの、すごくつらかったよね。","key":true},
      {"s":0,"en":"I just feel like such a failure.","ja":"自分が本当に情けなくて。"},
      {"s":1,"en":"Failing a couple of classes doesn't make you a failure. Not even close.","ja":"何科目か落としたって、ダメな人間ってことにはならない。全然違うよ。","key":true},
      {"s":0,"en":"...Oh, great. They just announced a twenty-minute delay.","ja":"…うわ。20分遅れだって、今アナウンスが。","fx":"ring"},
      {"s":1,"en":"Then I guess we've got time. Start from the beginning. I'm not going anywhere.","ja":"じゃあ時間あるね。最初から話して。私はどこにも行かないから。","key":true},
      {"s":0,"en":"Thanks. Honestly, I needed this more than the train.","ja":"ありがとう。正直、電車よりこっちが必要だった。"}
    ],
    "phrases": [
      {"en":"That must've been so hard to carry alone.","ja":"一人で抱えるのはつらかったよね","note":"must've＝must have。相手の苦労を想像して寄り添う。"},
      {"en":"~ doesn't make you a ~.","ja":"〜だからって〜なわけじゃない","note":"自分を責める相手の思い込みを、やさしく否定する。"},
      {"en":"I'm not going anywhere.","ja":"どこにも行かないよ","note":"「ずっとそばにいる」の意。支えになる定番の一言。"}
    ],
    "yourTurn": {"ja":"レオに「今すぐ全部決めなくていいよ」と伝えよう","en":"You don't have to figure everything out right now."}
  },
  {"id":"b9-offer-negotiation","band":9,"scene":"phone","title":"Let's Talk Numbers","titleJa":"内定の条件交渉","situation":"第一志望の会社から内定の電話。でも給与が予想より低い。","cast":[{"name":"Dana","role":"採用担当","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"So, we'd love to have you on board. The base is sixty-two thousand. Thoughts?","ja":"ぜひ入社していただきたいです。基本給は6万2千ドル。いかがですか？","fx":"ring"},
      {"s":1,"en":"First off, I'm thrilled. This is genuinely my top choice.","ja":"まず、本当にうれしいです。御社が心から第一志望なんです。"},
      {"s":0,"en":"I sense a 'but' coming.","ja":"「でも」が来そうな気がしますね。","fx":"laugh"},
      {"s":1,"en":"Ha, you read me right. Based on my research, I was hoping for something closer to seventy.","ja":"はは、お見通しですね。調べた相場からすると、7万に近い額を期待していまして。","key":true},
      {"s":0,"en":"Honestly, base salary's pretty locked in. My hands are tied there.","ja":"正直、基本給はほぼ固定で。そこは私にはどうにもできないんです。"},
      {"s":1,"en":"I totally get that. Is there any flexibility on other parts of the package, like a signing bonus?","ja":"よくわかります。ほかの条件、たとえば入社ボーナスなどに柔軟性はありますか？","key":true},
      {"s":0,"en":"Off the record? I was hoping you'd ask. There's already one approved.","ja":"ここだけの話？聞いてくれるのを待ってたんです。実はもう承認済みのがあって。","fx":"surprise"},
      {"s":1,"en":"Then I think we're very close to a yes.","ja":"それなら、ほぼ「はい」に近いと思います。","key":true},
      {"s":0,"en":"Perfect. I'll send the revised offer tonight.","ja":"完璧。今夜、修正版のオファーを送りますね。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"I was hoping for something closer to ~","ja":"〜に近い額を期待していました","note":"要求を柔らかく伝える交渉の定番。"},
      {"en":"Is there any flexibility on ~?","ja":"〜に柔軟性はありますか？","note":"一度断られても別の道を探れる聞き方。"},
      {"en":"My hands are tied.","ja":"私にはどうにもできない","note":"相手の権限の限界を示すサイン。責めずに次の手へ。"}
    ],
    "yourTurn": {"ja":"「返事をする前に、週末まで考えてもいいですか」と伝えよう","en":"Would it be okay if I took the weekend to think it over?"}
  },
  {"id":"b9-put-a-pin-in-it","band":9,"scene":"office","title":"Put a Pin in It","titleJa":"遠回しのNO","situation":"上司に新企画を提案。でも反応がどうも微妙だ。","cast":[{"name":"Rachel","role":"上司","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":1,"en":"So that's the pitch. A student ambassador program, launching this fall.","ja":"以上が提案です。今秋スタートの学生アンバサダー制度です。"},
      {"s":0,"en":"I love the energy. Let's put a pin in it for now.","ja":"その熱意はいいわね。いったん保留にしましょう。"},
      {"s":1,"en":"Can I be candid? 'Put a pin in it' usually means 'never.' Is that where this is?","ja":"率直に言っても？「保留」って普通は「ナシ」って意味ですよね。今そういう状況ですか？","key":true},
      {"s":0,"en":"Ha. You don't miss much, do you?","ja":"はは。よく見てるわね。","fx":"laugh"},
      {"s":1,"en":"I'd rather hear it straight. What's the real hesitation?","ja":"はっきり聞きたいんです。本当の懸念は何ですか？","key":true},
      {"s":0,"en":"It's not the idea. It's the budget, and frankly, it's above my pay grade.","ja":"アイデアじゃないの。予算よ。正直、私が決められる範囲を超えてるの。"},
      {"s":1,"en":"So who would I need to win over?","ja":"じゃあ、誰を説得すればいいですか？","key":true},
      {"s":0,"en":"The VP. Who, by the way, has been standing behind you this whole time.","ja":"副社長。ちなみに、さっきからずっとあなたの後ろに立ってるけど。","fx":"surprise"},
      {"s":1,"en":"...Hi. Do you have five minutes?","ja":"…どうも。5分だけお時間ありますか？","fx":"rush"}
    ],
    "phrases": [
      {"en":"Let's put a pin in it.","ja":"いったん保留にしよう","note":"文字通りは保留だが、実質NOのことも多い。"},
      {"en":"I'd rather hear it straight.","ja":"はっきり言ってもらえる方がいい","note":"遠回しな返事から本音を引き出す一言。"},
      {"en":"above my pay grade","ja":"私の権限を超えている","note":"決定権がないことを軽いユーモアで示す慣用句。"}
    ],
    "yourTurn": {"ja":"副社長に「30秒で要点だけ説明させてください」と頼もう","en":"Can I give you the thirty-second version?"}
  },
  {"id":"b9-last-seat-out","band":9,"scene":"airport","title":"The Last Seat Out","titleJa":"最後の一席","situation":"乗り継ぎに失敗。明日は姉の結婚式なのに次の便は満席。","cast":[{"name":"Agent","role":"空港スタッフ","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"I'm afraid the next flight to Denver is oversold. The earliest I can do is Thursday.","ja":"申し訳ありませんが、次のデンバー行きはオーバーブッキングで。最短で木曜になります。"},
      {"s":1,"en":"Thursday? My sister's getting married tomorrow. I'm in the wedding.","ja":"木曜？姉が明日結婚するんです。私、式に出る側なんです。","fx":"surprise"},
      {"s":0,"en":"I'm really sorry. The system's not giving me much to work with.","ja":"本当にすみません。システム上、打てる手があまりなくて。"},
      {"s":1,"en":"I know this isn't your fault. Is there anything at all, even if it's a long shot?","ja":"あなたのせいじゃないのはわかってます。何かありませんか、ダメ元でもいいので。","key":true},
      {"s":0,"en":"Well... I didn't say this, but Colorado Springs isn't that far from Denver.","ja":"まあ…私が言ったんじゃないですけど、コロラドスプリングスはデンバーからそう遠くないですよね。"},
      {"s":1,"en":"Wait. Are you saying there's a seat to Colorado Springs?","ja":"待って。コロラドスプリングス行きなら席があるってことですか？","key":true},
      {"s":0,"en":"One. Boarding in twelve minutes, Gate C4. You'd have to run.","ja":"一席だけ。搭乗開始まで12分、C4ゲート。走らないと。","fx":"rush"},
      {"s":1,"en":"You're a lifesaver. Seriously, I owe you one!","ja":"命の恩人です。本当に、この借りは返します！","key":true,"fx":"cheer"}
    ],
    "phrases": [
      {"en":"even if it's a long shot","ja":"ダメ元でも","note":"可能性が低くても頼みたい時の柔らかい一押し。"},
      {"en":"Are you saying ~?","ja":"〜ってことですか？","note":"遠回しなヒントの真意を確かめる。"},
      {"en":"I owe you one.","ja":"この借りは返すよ","note":"大きな感謝を伝えるカジュアルな定番。"}
    ],
    "yourTurn": {"ja":"姉に電話して「ギリギリになるけど、絶対に間に合わせる」と伝えよう","en":"I'm cutting it close, but I'll be there. I promise."}
  },
  {"id":"b9-meet-the-parents","band":9,"scene":"restaurant","title":"Meeting the Parents","titleJa":"恋人の両親と会食","situation":"恋人の両親と初めての食事。父親の質問がやけに鋭い。","cast":[{"name":"Mr. Brooks","role":"恋人の父","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"So, Emma tells me you design video games. That's... quite a career choice.","ja":"エマから聞いたけど、ゲームを作ってるんだって？それは…なかなかの職業選択だね。"},
      {"s":1,"en":"I get that a lot. It's way less glamorous than people think. Mostly spreadsheets and coffee.","ja":"よく言われます。思われてるほど華やかじゃないですよ。ほとんど表計算とコーヒーです。","key":true,"fx":"laugh"},
      {"s":0,"en":"And is there a future in that, would you say?","ja":"それで、将来性はあると思うかい？"},
      {"s":1,"en":"That's a fair question. The industry's bigger than film and music combined, so I'd like to think so.","ja":"もっともな質問です。業界は映画と音楽を合わせたより大きいので、あると信じています。","key":true},
      {"s":0,"en":"Hm. What are you working on now?","ja":"ふむ。今は何を作ってるんだい？"},
      {"s":1,"en":"A racing game called Neon Drift. It's still under wraps, though.","ja":"『ネオン・ドリフト』というレースゲームです。まだ非公開なんですけど。","key":true},
      {"s":0,"en":"Neon Drift? I've been in the beta for six months. I'm ranked fourth worldwide.","ja":"ネオン・ドリフト？半年前からベータ版をやってるよ。世界ランク4位だ。","fx":"surprise"},
      {"s":1,"en":"Hold on. You're not... 'GrandpaThunder'?","ja":"待ってください。まさか…「グランパサンダー」さん？","fx":"surprise"},
      {"s":0,"en":"Don't tell Emma. She thinks I do crosswords.","ja":"エマには内緒だよ。クロスワードをやってると思ってるから。","fx":"laugh"}
    ],
    "phrases": [
      {"en":"I get that a lot.","ja":"よく言われます","note":"含みのある質問も笑顔で受け流せる。"},
      {"en":"That's a fair question.","ja":"もっともな質問です","note":"鋭い質問を認め、落ち着いて答える前置き。"},
      {"en":"under wraps","ja":"まだ秘密で","note":"情報がまだ非公開であることを示す慣用句。"}
    ],
    "yourTurn": {"ja":"帰り際に「今夜は本当にありがとうございました。楽しかったです」と伝えよう","en":"Thank you so much for having me tonight. This was really lovely."}
  },
  {"id":"b9-groundhog-day","band":9,"scene":"online","title":"Groundhog Day Again","titleJa":"映画ネタで乗り切れ","situation":"米国チームとのビデオ会議。企画がまた振り出しに戻った。","cast":[{"name":"Tyler","role":"同僚","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Client rejected the design. Again. Third time. It's Groundhog Day over here.","ja":"クライアントがデザインを却下。また。3回目だ。同じ日を延々繰り返してる気分だよ。","fx":"sad"},
      {"s":1,"en":"At least Bill Murray learned piano. What have we learned?","ja":"ビル・マーレイはピアノを覚えたけどね。私たちは何を学んだ？","fx":"laugh"},
      {"s":0,"en":"Ha! That the client has no idea what they want.","ja":"はは！クライアントは自分が何を欲しいかわかってない、ってことかな。"},
      {"s":1,"en":"Okay, so let's throw a Hail Mary. We send them the wild version we scrapped.","ja":"じゃあ、一か八かの勝負に出よう。ボツにしたぶっ飛んだ案を送るの。","key":true},
      {"s":0,"en":"The neon one? That's either genius or career suicide.","ja":"ネオンのやつ？天才的か、キャリアの終わりか、どっちかだな。"},
      {"s":1,"en":"Nothing ventured, nothing gained. Worst case, it's just another Tuesday.","ja":"やってみなきゃ始まらない。最悪でも、いつもの火曜日よ。","key":true},
      {"s":0,"en":"Okay, I just hit send. And... they already replied. They love it!","ja":"よし、今送った。で…もう返信が来た。気に入ったって！","fx":"surprise"},
      {"s":1,"en":"Touchdown! And for the record, that was my idea.","ja":"タッチダウン！ちなみに、それ私のアイデアだからね。","fx":"cheer"},
      {"s":0,"en":"Noted. Now let's make sure tomorrow isn't Groundhog Day too.","ja":"了解。じゃあ明日まで同じことの繰り返しにならないようにしよう。","key":true,"fx":"laugh"}
    ],
    "phrases": [
      {"en":"It's Groundhog Day.","ja":"毎日が同じことの繰り返しだ","note":"同じ日を繰り返す映画が由来。ループ状態の比喩。"},
      {"en":"throw a Hail Mary","ja":"一か八かの賭けに出る","note":"アメフトの試合終盤の超ロングパスが由来。"},
      {"en":"Nothing ventured, nothing gained.","ja":"やってみなきゃ始まらない","note":"挑戦を後押しする定番のことわざ。"}
    ],
    "yourTurn": {"ja":"「次からは最初から攻めた案でいこう」と提案しよう","en":"Next time, let's lead with the bold idea."}
  },
  {"id":"b9-thats-on-us","band":9,"scene":"meeting","title":"That's on Us","titleJa":"責任はこちらに","situation":"大口顧客との緊急会議。納期遅れが続き、契約打ち切り寸前。","cast":[{"name":"Ms. Grant","role":"取引先の部長","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"I'll be blunt. Third missed deadline this quarter. My board's asking why we're still with you.","ja":"単刀直入に言います。今期3回目の納期遅れ。役員会から、なぜまだ御社と組むのかと聞かれています。"},
      {"s":1,"en":"That's fair, and I'm not going to sugarcoat it. That's on us, full stop.","ja":"ごもっともです。取り繕うつもりはありません。完全に当社の責任です。","key":true},
      {"s":0,"en":"No excuses? That's a first. Usually I get twenty slides on supply chains.","ja":"言い訳なし？初めてですね。いつもはサプライチェーンの話でスライド20枚なのに。","fx":"surprise"},
      {"s":1,"en":"You'll get the post-mortem in writing. But right now, here's what I can commit to.","ja":"原因分析は書面でお送りします。ですが今は、お約束できることをお伝えします。","key":true},
      {"s":0,"en":"I'm listening.","ja":"聞きましょう。"},
      {"s":1,"en":"A dedicated team on your account, weekly check-ins, and if we slip again, the next order's on us.","ja":"御社専任のチーム、毎週の進捗確認。そしてもしまた遅れたら、次の発注分は無償にします。","key":true},
      {"s":0,"en":"Bold. You realize I could hold you to that.","ja":"大胆ですね。その言葉、本当に守ってもらいますよ。"},
      {"s":1,"en":"I'd be disappointed if you didn't.","ja":"そうしていただかないと、むしろ困ります。"},
      {"s":0,"en":"You know, I came in here to fire you. Let's see how Q2 goes.","ja":"実は今日、契約を切るつもりで来たんです。第2四半期の様子を見ましょう。","fx":"surprise"}
    ],
    "phrases": [
      {"en":"I'm not going to sugarcoat it.","ja":"取り繕うつもりはありません","note":"sugarcoat＝糖衣をかける。悪い話を率直に伝える前置き。"},
      {"en":"That's on us, full stop.","ja":"完全にこちらの責任です","note":"on us＝私たちの責任（おごりの意も）。full stopで言い切る。"},
      {"en":"Here's what I can commit to.","ja":"お約束できるのはこれです","note":"謝罪のあとは具体策へ。信頼回復の転換点になる一言。"}
    ],
    "yourTurn": {"ja":"グラントさんに「月曜の朝までに改善計画をお送りします」と伝えよう","en":"I'll have a full recovery plan in your inbox by Monday morning."}
  },
  {"id":"b9-big-shoes","band":9,"scene":"party","title":"Big Shoes to Fill","titleJa":"退職パーティーの乾杯","situation":"恩師の退職パーティー。急に乾杯のスピーチを任された。","cast":[{"name":"Frank","role":"退職する上司","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Heads-up, kid. Our CEO's stuck on the 405, so guess who's giving the toast?","ja":"おい、知らせとくぞ。社長が405号線（LAの渋滞名所）で足止めだ。乾杯の挨拶、誰がやると思う？","fx":"rush"},
      {"s":1,"en":"Me? Oh, wonderful. Okay. Everyone, can I steal your attention for a sec?","ja":"私？あら、最高。えー、皆さん、少しだけこちらに注目いただけますか？","key":true,"fx":"ring"},
      {"s":1,"en":"For those who don't know me, Frank hired me three years ago, against his better judgment.","ja":"ご存じない方のために。フランクは3年前、自分の良識に逆らって私を採用しました。","fx":"laugh"},
      {"s":0,"en":"Tell 'em about the server crash!","ja":"サーバーダウンの話をしてやれ！"},
      {"s":1,"en":"Day two, I crashed the whole site. Frank just said, 'Well, now you know where the off switch is.'","ja":"入社2日目、私はサイト全体を落としました。フランクは一言「これで電源の場所がわかったな」。","fx":"laugh"},
      {"s":1,"en":"All jokes aside, he never once made me feel small. So, to Frank. Big shoes to fill.","ja":"冗談はさておき、彼は一度も私を見下しませんでした。では、フランクに乾杯。後を継ぐ人は大変です。","key":true,"fx":"cheer"},
      {"s":0,"en":"Funny you should say that. Monday, those shoes are yours. I recommended you.","ja":"面白いこと言うな。月曜から、その靴はお前のだ。俺が推薦しといた。","fx":"surprise"},
      {"s":1,"en":"Wait, what? You can't just drop that mid-toast!","ja":"え、ちょっと！乾杯の途中でそんな爆弾発言しないでよ！"}
    ],
    "phrases": [
      {"en":"Can I steal your attention for a sec?","ja":"少しだけ注目してもらえますか？","note":"場の注目を集める軽い定番。stealで恐縮した感じが出る。"},
      {"en":"All jokes aside, ~","ja":"冗談はさておき","note":"笑いのあとで本題に切り替える合図。スピーチの山場に。"},
      {"en":"Big shoes to fill.","ja":"後を継ぐのは大変だ","note":"前任者の偉大さを称える慣用句。fill ~'s shoes＝後を継ぐ。"}
    ],
    "yourTurn": {"ja":"フランクに「光栄です。期待に応えられるよう頑張ります」と伝えよう","en":"I'm honored, Frank. I'll do my best to live up to it."}
  },
  {"id":"b9-keep-an-eye","band":9,"scene":"clinic","title":"Keep an Eye on It","titleJa":"「様子を見ましょう」","situation":"父の検査結果を聞きに付き添い。医師の言い方が気になる。","cast":[{"name":"Dr. Patel","role":"医師","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"The scan shows a small spot. For now, let's just keep an eye on it.","ja":"検査で小さな影が見つかりました。今のところは、様子を見ましょう。"},
      {"s":1,"en":"When you say 'keep an eye on it,' is that 'nothing to worry about,' or 'let's not panic yet'?","ja":"「様子を見る」というのは「心配ない」ですか、それとも「まだ慌てなくていい」ですか？","key":true},
      {"s":0,"en":"Honestly? Somewhere in between. Most of these turn out to be nothing.","ja":"正直に言うと、その中間です。ほとんどは何でもないんですが。"},
      {"s":1,"en":"'Most' is doing a lot of heavy lifting in that sentence.","ja":"その「ほとんど」に、ずいぶん重みがかかっていますね。","key":true},
      {"s":0,"en":"You're perceptive. I'd like a follow-up scan in three months, not six.","ja":"鋭いですね。半年後ではなく、3か月後に再検査をしたいんです。","fx":"sad"},
      {"s":1,"en":"Off the record, if this were your dad, would you get a second opinion?","ja":"ここだけの話、もしご自分のお父様だったら、セカンドオピニオンを取りますか？","key":true},
      {"s":0,"en":"Off the record? Absolutely. And I'll give you the name of the person I'd call.","ja":"ここだけの話？もちろんです。私ならこの人に頼む、という先生をご紹介します。","fx":"surprise"},
      {"s":1,"en":"Thank you. That's more reassuring than any 'it's probably nothing.'","ja":"ありがとうございます。「たぶん大丈夫」より、ずっと安心できます。"}
    ],
    "phrases": [
      {"en":"When you say ~, is that ~ or ~?","ja":"〜というのは、〜ですか、それとも〜？","note":"曖昧な言葉の真意を、具体的な選択肢で確かめる。"},
      {"en":"~ is doing a lot of heavy lifting.","ja":"〜という言葉に頼りすぎている","note":"一語に意味が寄りかかりすぎだと指摘する今風の言い方。"},
      {"en":"If this were your ~, would you ~?","ja":"もしあなたの〜なら、〜しますか？","note":"専門家の本音を引き出す聞き方。医師や弁護士に有効。"}
    ],
    "yourTurn": {"ja":"3か月の間に気をつけるべき症状がないか聞こう","en":"In the meantime, are there any symptoms we should be watching for?"}
  },
  {"id":"b9-small-world","band":9,"scene":"hotel","title":"Small World","titleJa":"世間は狭い","situation":"最終面接の前夜、ホテルのラウンジ。隣の客と話が弾む。","cast":[{"name":"Dana","role":"ラウンジの客","voice":"f"},{"name":"You","role":"あなた","voice":"m"}],
    "lines": [
      {"s":0,"en":"In town for business, or just escaping the snow?","ja":"お仕事で？それとも雪から逃げてきたの？"},
      {"s":1,"en":"Business, sort of. Final-round interview tomorrow at Halcyon. No pressure.","ja":"一応仕事です。明日ハルシオンで最終面接。プレッシャーなんて全然。"},
      {"s":0,"en":"Ooh, Halcyon. I've heard their interviews are intense.","ja":"へえ、ハルシオン。あそこの面接、厳しいって聞くわ。"},
      {"s":1,"en":"Between you and me, I hear the VP running it is kind of a shark.","ja":"ここだけの話、面接担当のVPがかなり手ごわいらしくて。","key":true},
      {"s":0,"en":"A shark. Interesting. Anything else I should know about her?","ja":"手ごわい、ね。面白い。彼女について、他に知っておくべきことは？"},
      {"s":1,"en":"...Wait. Why do I get the feeling I just put my foot in my mouth?","ja":"…待って。なんか今、とんでもない失言をした気がするんですけど。","key":true,"fx":"surprise"},
      {"s":0,"en":"Dana Holt, VP of Product. See you at nine.","ja":"ダナ・ホルト、製品担当VPよ。では明日9時に。","fx":"laugh"},
      {"s":1,"en":"Well, this is mortifying. In my defense, 'shark' was meant as a compliment.","ja":"これは恥ずかしすぎる。弁解させてください、「手ごわい」は褒め言葉のつもりで。","key":true},
      {"s":0,"en":"Nice save. Keep that up tomorrow and you'll do just fine.","ja":"うまく切り返したわね。明日もその調子なら大丈夫よ。"}
    ],
    "phrases": [
      {"en":"Between you and me, ~","ja":"ここだけの話","note":"内緒話の前置き。相手が誰かを確かめてから使おう。"},
      {"en":"put my foot in my mouth","ja":"失言する","note":"口に足を突っ込む＝うっかり失言。自分のミスを認める時に。"},
      {"en":"In my defense, ~","ja":"弁解させてもらうと","note":"自分の言動を釈明する前置き。冗談めかしても使える。"}
    ],
    "yourTurn": {"ja":"ダナに「少なくとも雑談は済んだので、明日が楽しみです」と冗談を言おう","en":"Well, at least we got the small talk out of the way. I'm actually looking forward to tomorrow."}
  },
  {"id":"b9-flagged-by-ai","band":9,"scene":"campus","title":"Flagged by the Detector","titleJa":"AI判定の疑い","situation":"教授の研究室へ。レポートがAI生成と判定されたらしい。","cast":[{"name":"Prof. Reed","role":"教授","voice":"m"},{"name":"You","role":"あなた","voice":"f"}],
    "lines": [
      {"s":0,"en":"Thanks for coming in. Your essay got flagged as AI-generated.","ja":"来てくれてありがとう。君のレポートが、AI生成だと判定された。"},
      {"s":1,"en":"Oh. Okay. I can see why that'd raise a red flag, but I wrote every word of it.","ja":"そうですか。疑われるのはわかりますが、一語残らず自分で書きました。","key":true},
      {"s":0,"en":"The detector says ninety-two percent. That's hard to argue with.","ja":"判定ツールは92%だ。反論は難しいよ。"},
      {"s":1,"en":"I'm not trying to be difficult, but those tools aren't exactly airtight. Can I walk you through my drafts?","ja":"困らせるつもりはないのですが、あのツールは完璧とは言えません。下書きを順にお見せしてもいいですか？","key":true},
      {"s":0,"en":"Go ahead.","ja":"どうぞ。"},
      {"s":1,"en":"Here's my version history. Twelve drafts, three weeks, and one very bad first paragraph.","ja":"これが編集履歴です。下書き12回、3週間、それにひどい最初の段落が一つ。","fx":"laugh"},
      {"s":0,"en":"Huh. Full disclosure: I ran my own syllabus through it this morning. Eighty percent.","ja":"ふむ。正直に言うと、今朝自分のシラバスを判定にかけたら80%だった。","fx":"surprise"},
      {"s":1,"en":"So we're both robots, then.","ja":"じゃあ、二人ともロボットってことですね。","fx":"laugh"},
      {"s":0,"en":"Apparently. Flag's cleared. And for what it's worth, that first paragraph wasn't that bad.","ja":"どうやらね。疑いは取り消す。それと一応言っておくと、あの最初の段落、そこまで悪くなかったよ。","fx":"cheer"}
    ],
    "phrases": [
      {"en":"I can see why ~, but ~","ja":"〜なのはわかりますが〜","note":"相手の判断に理解を示してから、はっきり否定する。"},
      {"en":"I'm not trying to be difficult, but ~","ja":"困らせるつもりはないのですが〜","note":"目上の相手に異議を唱える時の丁寧なクッション。"},
      {"en":"Can I walk you through ~?","ja":"〜を順を追って説明してもいいですか？","note":"walk ~ through＝一つずつ案内する。証拠を示す時に。"}
    ],
    "yourTurn": {"ja":"教授に「次に同じことがあったら、記録に残す前に話をさせてほしい」と頼もう","en":"If this ever comes up again, could we talk before anything goes on my record?"}
  }
];
