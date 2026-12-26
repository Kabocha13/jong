// 英語タブ (64.0〜) の LLM の部分 (設計書 6.1 の段階5・5.5・5.6)。
//   ANTHROPIC_API_KEY が functions/.env (コミットしない) か実行環境にあるときだけ動く。無ければ aiEnabled() が false で、
//   画面は本人のチェック・台本のロールプレイに切り替わる (english.js の measureUtterance は AI 無しでも動く)。
//   判定のぶれを抑えるため、注釈は同じ発話を2回判定し、両方が誤りとしたものだけを採る (設計書 6.3)。

import Anthropic from '@anthropic-ai/sdk';

export const AI_MODEL = 'claude-opus-5-5';

let client = null;

export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function getClient() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60000 });
  return client;
}

// 誤りの種類 (重点項目のキー)。画面の表示名もここで持つ
export const ERROR_TYPES = {
  tense: '時制',
  article: '冠詞',
  plural: '単数・複数',
  agreement: '主語と動詞の一致',
  preposition: '前置詞',
  word_choice: '語の選び方',
  word_order: '語順',
  verb_form: '動詞の形',
  missing_word: '語の抜け',
  pronoun: '代名詞',
  other: 'その他'
};

/** 決まった形の JSON で答えさせる。user は文字列か、画像を含むブロックの配列 (言語化の verbal-ai.js も使う) */
export async function callJson({ system, user, schema, effort = 'medium', maxTokens = 4000 }) {
  const response = await getClient().beta.messages.create({
    model: AI_MODEL,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort, format: { type: 'json_schema', schema } }
  });
  if (response.stop_reason === 'refusal') throw new Error('AI が判定を断りました。');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return JSON.parse(text);
}

const ANNOTATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clauses', 'errorFreeClauses', 'wordsPerClause', 'repairs', 'achieved', 'errors', 'errorTypes', 'asrSuspects'],
  properties: {
    clauses: { type: 'integer', description: 'AS-unit 風の節の数 (独立節と従属節を別に数える)' },
    errorFreeClauses: { type: 'integer', description: '文法・語法・語順の誤りが一つもない節の数。発音と言いよどみは数えない' },
    wordsPerClause: { type: 'number' },
    repairs: { type: 'integer', description: '語句の繰り返し・言いかけてやめた語・言い換えの回数 (文字起こしに残っている分)' },
    achieved: { type: 'array', items: { type: 'boolean' }, description: '達成チェックの各項目を満たしたか (同じ順・同じ数)' },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['wrong', 'right', 'type', 'note'],
        properties: {
          wrong: { type: 'string', description: '学習者が言った部分 (文字起こしから原文のまま)' },
          right: { type: 'string', description: '自然で正しい言い方 (短く)' },
          type: { type: 'string', enum: Object.keys(ERROR_TYPES) },
          note: { type: 'string', description: '日本語で一言の説明' }
        }
      }
    },
    errorTypes: { type: 'array', items: { type: 'string', enum: Object.keys(ERROR_TYPES) } },
    asrSuspects: { type: 'array', items: { type: 'string' }, description: '文脈に合わず、発音のせいで聞き違えられたと思われる語 (文字起こしのまま)' }
  }
};

const FEEDBACK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['corrections', 'stuck', 'phraseCandidates', 'drillWords'],
  properties: {
    corrections: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['wrong', 'right', 'type', 'note'],
        properties: { wrong: { type: 'string' }, right: { type: 'string' }, type: { type: 'string', enum: Object.keys(ERROR_TYPES) }, note: { type: 'string', description: '日本語で1〜2文の短い文法の説明。なぜその形になるかを、ほかの場面にも使える決まりとして言う (例: 過去の出来事は動詞を過去形にする。go → went)' } }
      }
    },
    stuck: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['context', 'options'],
        properties: { context: { type: 'string', description: '詰まった・言いよどんだ箇所 (日本語で場面を一言)' }, options: { type: 'array', items: { type: 'string' }, description: 'その場で使える英語の言い方を2通り' } }
      }
    },
    phraseCandidates: { type: 'array', items: { type: 'string' }, description: 'この話題で次に使える定型句 (2〜5語)。3つまで' },
    drillWords: { type: 'array', items: { type: 'string' }, description: '発音練習用。聞き違えられた語と同じ音を含む基本語を5つ (指定があるときだけ)' }
  }
};

function taskBlock(task) {
  return [
    `Situation: ${task.situation}`,
    `Instruction: ${task.instruction}`,
    `Achievement checklist (judge each, same order): ${task.checks.map((c, i) => `${i + 1}. ${c}`).join(' / ')}`
  ].join('\n');
}

// 英語の音声認識は日本語の固有名詞 (地名・人名・店名・料理名など) を英単語に崩して書くことが多い (例: Shibuya → "she view ya")。
// 発音の問題ではないので、誤り・発音練習の対象にしない
const JP_NAMES = 'The recognizer is set to US English, so Japanese proper nouns and Japanese words (places, people, shops, foods, events) are often written as unrelated English words. Read them as the intended Japanese word, never count them as errors, and never list them in asrSuspects (they are not pronunciation problems).';

const ANNOTATE_SYSTEM = [
  'You are a strict, consistent annotator of Japanese adult learners’ spontaneous English speech for a fluency-and-accuracy tracking app.',
  'The transcript comes from automatic speech recognition, so fillers may be missing and some words may be misheard; do not count likely misrecognitions as grammar errors, list them in asrSuspects instead.',
  JP_NAMES,
  'Segment into clauses (count independent and dependent finite clauses; a fragment that functions as an answer counts as one clause).',
  'An error is a grammar, usage, or word-order problem a proficient listener would notice. Ignore pronunciation, fillers, and repetitions.',
  'errors: list every error you counted, at most 12, each with the learner’s exact words.',
  'achieved: one boolean per checklist item, in order. Judge only what was actually said.'
].join('\n');

/** 1つの発話の注釈 (2回判定して一致した誤りだけ採用) */
export async function annotateUtterance({ task, transcript }) {
  const user = `${taskBlock(task)}\n\nTranscript:\n"""${transcript}"""`;
  const [a, b] = await Promise.all([
    callJson({ system: ANNOTATE_SYSTEM, user, schema: ANNOTATE_SCHEMA }),
    callJson({ system: ANNOTATE_SYSTEM, user, schema: ANNOTATE_SCHEMA })
  ]);
  const key = e => `${String(e.wrong).toLowerCase().trim()}`;
  const inB = new Set(b.errors.map(key));
  const agreed = a.errors.filter(e => inB.has(key(e)));
  const clauses = Math.max(1, Math.round((a.clauses + b.clauses) / 2));
  // 一致した誤りの数から誤りのない節を出す (1つの節に誤りが2つあっても1節と数えるため、両判定の多い方を上限にする)
  const errorFree = Math.min(clauses, Math.max(a.errorFreeClauses, b.errorFreeClauses, clauses - agreed.length));
  const checks = task.checks.map((_, i) => Boolean(a.achieved[i]) && Boolean(b.achieved[i]));
  const types = [...new Set(agreed.map(e => e.type))];
  return {
    clauses,
    errorFreeClauses: errorFree,
    wordsPerClause: Math.round(((a.wordsPerClause + b.wordsPerClause) / 2) * 10) / 10,
    repairs: Math.round((a.repairs + b.repairs) / 2),
    achieved: checks,
    errors: agreed,
    errorTypes: types,
    asrSuspects: a.asrSuspects.filter(w => b.asrSuspects.map(x => x.toLowerCase()).includes(w.toLowerCase()))
  };
}

/** 事後フィードバック (設計書 5.5): 指摘2〜3点、詰まった箇所の言い方2通り、定型句の候補 */
export async function feedbackFor({ task, transcripts, errors, focusType, savedPhrases, drillWord }) {
  const system = [
    'You give post-task feedback to a Japanese adult learner of English who just repeated the same talk three times.',
    JP_NAMES,
    'Pick only 2-3 corrections from the provided agreed error list (never invent new ones). If a focus error type is given, prioritise it.',
    'Prefer errors that recur across the three attempts and that matter for being understood.',
    'For each correction, note must be a short metalinguistic explanation in Japanese (1-2 sentences): state the general rule behind the correct form so the learner can apply it elsewhere, not just restate the fix.',
    'stuck: find up to 2 places where the learner clearly struggled to find words (restarts, abandoned phrases, very short or vague wording) and give two natural ways to say it.',
    'phraseCandidates: up to 3 short reusable chunks for this task the learner has not saved yet.',
    'Notes and contexts must be in Japanese; English examples must be natural spoken English at the learner’s level.'
  ].join('\n');
  const user = [
    taskBlock(task),
    `Focus error type: ${focusType || 'none'}`,
    `Already saved phrases: ${savedPhrases.slice(0, 40).join(' | ') || 'none'}`,
    drillWord ? `Pronunciation drill needed for the sound in: "${drillWord}" (give 5 drillWords)` : 'No pronunciation drill needed (drillWords: []).',
    `Agreed errors: ${JSON.stringify(errors)}`,
    ...transcripts.map((t, i) => `Attempt ${i + 1}:\n"""${t}"""`)
  ].join('\n\n');
  const out = await callJson({ system, user, schema: FEEDBACK_SCHEMA });
  out.corrections = out.corrections.slice(0, 3);
  out.stuck = out.stuck.slice(0, 2).map(s => ({ ...s, options: s.options.slice(0, 2) }));
  out.phraseCandidates = out.phraseCandidates.slice(0, 3);
  out.drillWords = drillWord ? out.drillWords.slice(0, 5) : [];
  return out;
}

const ROLEPLAY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'achieved', 'done'],
  properties: {
    reply: { type: 'string', description: '相手役の次の発話。2文まで' },
    achieved: { type: 'array', items: { type: 'boolean' }, description: 'ここまでの学習者の発話で達成チェックの各項目を満たしたか' },
    done: { type: 'boolean', description: '用件が片付いて会話を閉じた' }
  }
};

/** ロールプレイの相手役の1ターン (設計書 5.6) */
export async function roleplayTurn({ task, turns, savedPhrases, twistUsed, phraseScenes }) {
  const system = [
    'You play the other person in a task-based English role-play with a Japanese adult learner. Stay in character; never teach or explain.',
    JP_NAMES,
    'Rules: at most 2 short sentences per turn so the learner speaks more.',
    'If the learner’s meaning is unclear, ask back using the correct form (a recast). Let understandable errors pass.',
    'At least once, give an unexpected response that pushes the learner off any prepared script (the scenario twist is a good choice).',
    'Create at least two moments where one of the learner’s saved phrases would naturally fit, without quoting the phrase.',
    'Close politely once every checklist item is achieved.',
    'achieved: judge each checklist item cumulatively from the learner’s turns only.'
  ].join('\n');
  const user = [
    taskBlock(task),
    `Your opening line was: "${task.opener}"`,
    `Scenario twist to use if not used yet: "${task.twist}" (used already: ${twistUsed ? 'yes' : 'no'})`,
    `Learner’s saved phrases: ${savedPhrases.slice(0, 20).join(' | ') || 'none'} (phrase moments created so far: ${phraseScenes})`,
    'Conversation so far:',
    ...turns.map(t => `${t.who === 'ai' ? 'You' : 'Learner'}: ${t.text}`)
  ].join('\n');
  const out = await callJson({ system, user, schema: ROLEPLAY_SCHEMA, effort: 'low', maxTokens: 1500 });
  out.achieved = task.checks.map((_, i) => Boolean(out.achieved[i]));
  return out;
}

const TASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'tier', 'situation', 'instruction', 'checks', 'opener', 'twist', 'phrases'],
  properties: {
    title: { type: 'string', description: '日本語で15字以内' },
    tier: { type: 'integer', description: '1描写 2経験談 3説明 4意見と理由 5交渉・説得' },
    situation: { type: 'string', description: '日本語' },
    instruction: { type: 'string', description: '日本語。独話で何を話すか' },
    checks: { type: 'array', items: { type: 'string' }, description: '日本語の達成チェック4つ' },
    opener: { type: 'string', description: '相手役の最初の英語のせりふ' },
    twist: { type: 'string', description: '相手役の想定外の英語の返答' },
    phrases: { type: 'array', items: { type: 'string' }, description: '使える英語の定型句3つ' }
  }
};

/** 「英語で実際に困る場面」の一言から、タスクの下書きを作る (設計書 5.4。人が確認してから追加する) */
export async function draftTask({ description, scene }) {
  const system = 'You design speaking tasks for Japanese adult learners of English, in a fixed format. Write Japanese fields in natural Japanese and English fields in natural spoken English.';
  const user = `Scene: ${scene}\nThe learner says this situation is hard for them in English:\n"""${description}"""`;
  return callJson({ system, user, schema: TASK_SCHEMA, effort: 'low', maxTokens: 2000 });
}

const GLOSS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'ja'],
        properties: { text: { type: 'string', description: '渡された英語の句そのまま' }, ja: { type: 'string', description: '自然な日本語。空欄の「…」はそのまま残す' } }
      }
    }
  }
};

/** 定型句クイズ (設計書 5.7) の問題文: 保存した英語の句に、言いたい内容としての日本語を付ける */
export async function glossPhrases(texts) {
  const system = 'You write Japanese cues for an English phrase recall quiz for Japanese adult learners. For each English phrase, give the natural Japanese a speaker would want to express with it, so that the learner must recall the English. Keep "…" placeholders where they are. Do not include English words in the Japanese.';
  const user = texts.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const out = await callJson({ system, user, schema: GLOSS_SCHEMA, effort: 'low', maxTokens: 1500 });
  return (out.items || []).filter(x => texts.includes(x.text) && x.ja);
}

const CHAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'wrong', 'right', 'note'],
  properties: {
    reply: { type: 'string', description: '相手役の英語の返事。2文まで。最後に相手への質問を1つ' },
    wrong: { type: 'string', description: '直前の学習者の発言で言い直した部分 (発言のまま)。誤りが無ければ空文字' },
    right: { type: 'string', description: '自然で正しい言い方 (返事の中で言い直した形)。誤りが無ければ空文字' },
    note: { type: 'string', description: '日本語で1文の文法の説明。誤りが無ければ空文字' }
  }
};

/** 3分の会話 (設計書 5.9) の相手役。誤りは言い直し (recast) で返し、会話は止めない */
export async function chatTurn({ topic, turns }) {
  const system = [
    'You are a friendly conversation partner for a Japanese adult learner of English in a short 3-minute chat. Keep it natural and casual.',
    JP_NAMES,
    'Rules: at most 2 short sentences per turn, and end with one simple question so the learner keeps talking.',
    'If the learner\'s last message has a grammar or word-choice error, reuse their meaning in your reply with the correct form (a recast), without pointing out the error or explaining. Report it in wrong/right/note. Ignore minor slips that a listener would not notice. If there is no such error, leave wrong, right and note empty.',
    'Never switch to Japanese. Never teach.'
  ].join('\n');
  const history = turns.map(t => `${t.who === 'me' ? 'Learner' : 'You'}: ${t.text}`).join('\n');
  const user = turns.length
    ? `Topic (Japanese): ${topic}\n\nConversation so far:\n${history}\n\nWrite your next turn.`
    : `Topic (Japanese): ${topic}\n\nStart the chat with one friendly opening question about the topic. Leave wrong, right and note empty.`;
  const out = await callJson({ system, user, schema: CHAT_SCHEMA, effort: 'low', maxTokens: 1200 });
  const recast = turns.length && out.wrong && out.right ? { wrong: out.wrong, right: out.right, note: out.note || '' } : null;
  return { reply: String(out.reply || '').slice(0, 600), recast };
}
