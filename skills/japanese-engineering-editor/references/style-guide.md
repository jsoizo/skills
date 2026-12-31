# Japanese software-engineering style guide

Use this guide for translation or substantive rewriting. The objective is fast and accurate comprehension by Japanese engineers, not the elimination of English loanwords.

## Information structure

- Put the condition before the result when the condition determines how the sentence is read.
- State the component or reader action once; omit repeated subjects when they remain obvious. English states a subject in every sentence; do not turn each one into a new `Xは` while the topic stays the same.
- A thing as the subject of a passive verb (非情の受身) reads as translationese in two cases:
  - An English `by X` copied as `Xによって…される`. Make X the subject (`ゲートウェイがトークンを1時間ごとにローテーションします`), or keep the thing as the topic with an active verb (`トークンはゲートウェイが1時間ごとにローテーションします`).
  - A reply or report that hides what you or the reader did (`見出しが採用されました`, `規則が適用されていなかった`, `READMEに提案が反映されました`). The reader has to work out who acted. For your own actions, use an active verb and leave out `私が` (`READMEは提案どおりに直しました`). For the reader's actions, an intransitive verb usually reads better than `あなたが` (`見出しは最終版でも言い切りの形のまま残っています`). Do not use an intransitive verb to avoid saying what you did.

  Keep the passive for system behavior with no actor in focus (`リクエストが再試行されることがあります`, `インポート全体が中断されます`) and for a third party who does not matter to the reader (`PRは今朝マージされました`).
- Split a sentence when it contains more than one independent condition or consequence.
- Prefer chronological order for procedures and causal order for explanations.
- In reference documentation, lead with what the API does. In tutorials, lead with what the reader should do.
- Do not stage a claim as a rhetorical question and its answer (`答えは「直す」です`, `〜か？ はい、〜です`). State the claim directly, with a concrete subject: `同期処理は直します`.
- Do not open with a preview of the structure (`以下では…を説明します`, `問いが2つあります`, `この節では…を扱います`). Start with the content or the conclusion.
- Do not use a bare demonstrative (`ここ`, `これ`, `それ`) as the topic of a sentence unless nearby text makes its referent unambiguous. Name the referent instead, for example `この判断は`. `この` + noun already names its referent.
- Use the same sentence frame for parallel claims, with each item's subject as the topic (`同期処理は…。WebFluxを続けるかどうかは…。`). Do not frame parallel items as questions (`1つ目は…かどうかです。`). When the items differ in status, mark the contrast with the topics themselves or with `前者は…／後者は…`, not with `これは…／こちらは…`.
- Use `どちら` or `両方` only after the alternatives have been named in the text. If the source does not name the alternatives, do not invent them; rephrase instead, for example `続けるかどうかに関係なく`.
- When splitting a long sentence, keep the logical link. A sentence that gives the reason for the previous one ends with `〜からです`.

## 読点

Place a 読点 where the Japanese sentence needs one, not where the English had a comma. Keep it:

- at the boundary between two long modifiers of the same predicate;
- after a long phrase placed before the subject, or after an object moved ahead of the subject (`接続の作成から破棄までを、このサービスが管理します`);
- where removing it changes what a phrase modifies or makes the reader re-parse. A topic followed by a relative clause (`このフレームワークは、推奨する設計を…`) and a condition followed by a clause with its own subject (`タイムアウトを延ばすと、DBが本当に止まったときも検知が遅れます`) both misread without one;
- after a sentence-initial conjunction or connective (`ただし、`, `なお、`, `一方、`, `この場合、`);
- after 連用中止, or after `が`, `ので`, `から`, or `けれど` when another clause follows.

Test every other 読点 by deleting it and rereading. If the sentence still parses the same way on first reading, leave it out. A short phrase, or a short `と`, `ば`, or `たら` condition, that leads straight into a single predicate rarely passes, even when English sets it off with a comma (`For now,`, `In the old layout,`, `If the write succeeds,`): `旧レイアウトでは、このページが先頭です` becomes `旧レイアウトではこのページが先頭です`.

Do not strip 読点 after `は` across the board. Keep it when the topic is long or another `では` or `には` phrase follows (`この案は、2章ではそのまま成り立ちます`).

When a sentence would need a fourth 読点 outside a noun list, or chains three clauses with 連用中止 or `が`, split it or use a list instead.

Readers scan headings, titles, and bold labels instead of parsing them. A heading that seems to need a 読点 is a sentence or holds two points. Do not just delete the 読点. Cut the heading to its main point and leave the rest to the body: `設定ファイルを読み、環境変数で上書きする` becomes `環境変数が設定ファイルより優先される`. A section heading that runs past about 25 characters usually needs the same cut. A 読点 that itself separates listed nouns (`設計、実装、テスト`) stays, but do not add one after `と` or `や` (`テストの前提と残っている作業`).

Other English punctuation follows the same rule. Do not carry a colon or a dash into Japanese prose because the English had one. An aside in parentheses that carries its own clause (a condition, a qualification, a relative clause) goes into the sentence through word order or into its own sentence: `このフラグ（デフォルトでは無効で、次のリリースで削除予定）を有効にすると…` becomes `このフラグはデフォルトでは無効です。有効にすると…。なお、このフラグは次のリリースで削除する予定です。` Drop an aside only when it repeats what the text already says. Parentheses that label the thing just named stay: the original term or an abbreviation at first use (`結果整合性（eventual consistency）`, `サービスレベル目標（SLO）`), an identifier, a unit, or a cross-reference.

## Spacing between Japanese and half-width characters

Do not put a space between Japanese text and half-width letters, digits, or inline code: `Kotlinのバージョン`, `3つの場合`, `READMEを直す`, `` `language`設定 ``, not `Kotlin のバージョン`, `3 つの場合`.

Keep the spaces inside an English phrase (`Kotlin Fest 2026で話した`, `Functional Core, Imperative Shellの考え方`) and the ones Markdown syntax needs, such as the space after a list marker or a heading marker. Do not touch spaces inside code, commands, or quotations.

## Terminology decisions

Classify a term before choosing its Japanese form.

1. **Established term:** retain the conventional form, such as `キャッシュを無効化する`.
2. **Useful loanword:** retain it and explain its behavior on first use, such as `ハイドレーション`.
3. **Contextual verb:** translate the actual operation, not the dictionary headword.
4. **English metaphor:** replace it with the concrete technical consequence.
5. **Product label or identifier:** match the official UI or source exactly.

Do not create a global mapping for polysemous words. Scope entries by technology and sense. For example, `resolve` may mean dependency resolution, DNS lookup, URL conversion, promise settlement, or problem resolution.

Approved term choices, each scoped to one sense:

| Sense | Use | Avoid |
| --- | --- | --- |
| `version` of software, a library, a language, or an API | `バージョン` (`Kotlinのバージョンがずれる`, `detektのバージョンを上げる`) | `版` (`Kotlinの版`, `同じ版にする`) |
| Kotlin coroutines: the set of elements a coroutine carries (`CoroutineContext`) | `coroutine context` (`coroutine contextに鍵を入れる`) | `コルーチンの文脈`, `コルーチンコンテキスト`, `coroutine コンテキスト`, bare `文脈` |
| Kotlin coroutines: one entry of a coroutine context (`CoroutineContext.Element`) | `coroutine contextの要素`, or `` `CoroutineContext.Element` `` at first use | `独自の要素` with no referent |
| Kotlin language feature `context(...)` (KEEP-367) | `context parameters` (`context parametersで渡す`) | `コンテキストパラメータ`, `文脈引数` |
| Kotlin language feature that preceded context parameters | `context receivers` | `コンテキストレシーバー` |
| Reactor: the key-value store a subscriber carries (`reactor.util.context.Context`) | `Reactor Context`, or `` `ReactorContext` `` for the coroutine element | `Reactorの文脈`, `リアクターコンテキスト` |
| Kotlin coroutines: a function marked `suspend` | `suspend関数` | `中断関数`, `サスペンド関数` |
| Spring Security: the holder of the authenticated user (`SecurityContext`) | `` `SecurityContext` `` | `セキュリティコンテキスト`, `セキュリティの文脈` |

Keep a framework- or language-specific term in English when its official documentation is in English and a katakana or translated form would not lead a reader to that documentation. A katakana form that Japanese engineers already use and search for stays in katakana, such as `セッション`, `トランザクション`, and `キャッシュ`. Do not mix the two halves of one term (`coroutine コンテキスト`). Do not replace an English term with a generic Japanese word such as `文脈` that also has an everyday sense.

`版` still fits editions of printed works, such as `第2版`.

## Frequent translationese patterns

| Pattern | Usually weak | Prefer |
| --- | --- | --- |
| allows you to | ～することを許可します | ～できます／～するには |
| provides | ～を提供します | ～があります／～を返します／～を利用できます |
| is responsible for | ～に責任があります | ～を担当します／～を実行します |
| is used to | ～するために使用されます | ～に使います／～します |
| against | ～に対して | 文脈に応じて「基準に」「照合して」「接続して」 |
| surface | 表面化する | 返す／通知する／表示する |
| opinionated | 意見を持った | 設計や利用方法を強く規定する |
| abstraction leaks | 抽象化がリークする | 下位実装の都合が利用側から見える |
| early stage | アーリーステージ | 前半のステージ／先に実行されるステージ |
| review how ... works | ～がどう機能するかレビューする | ～の仕組みを確認する |
| time window, meaning the period after an event | 10分の窓 | 開始から10分／10分の制限／直近10分間 |

These are diagnostics, not blind substitutions. `提供する`, `サポートする`, and passive voice are acceptable when they express the intended meaning naturally.

## Modality and precision

- `must` normally expresses a requirement: `～する必要があります` or `～しなければなりません`.
- `should` normally expresses a recommendation, not a requirement.
- `may` can express permission or possibility; determine which from context.
- Preserve `only`, `unless`, `except`, default behavior, version boundaries, and failure conditions.
- Do not replace a precise mechanism with an easier but broader claim.

## Genre adjustments

- **API reference:** concise, declarative, terminology-stable.
- **Tutorial:** imperative or reader-centered, ordered by action.
- **ADR/RFC:** retain alternatives, trade-offs, uncertainty, and decision status.
- **Incident report:** distinguish observed fact, hypothesis, cause, and remediation.
- **Code review:** state the risk and requested change directly; avoid unnecessarily authoritative wording.
- **Release notes:** state what changed, who is affected, and whether action is required.
- **Blog article and slides:** where a section argues a point, make its heading or slide title state that point in one short clause, in plain form without 句点, and no more certain than the body: `素朴な実装からは3つの場合が読み取りにくい`, not `素朴な実装の問題点`. Short or descriptive sections keep topic headings, and so do reference docs and procedures (`インストール`).

## Final checks

- Could an engineer predict the behavior from the Japanese alone?
- Would searching the Japanese term lead to the expected ecosystem terminology?
- Did a natural rewrite weaken a condition or requirement?
- Does every pronoun or omitted subject still have one plausible referent?
- Does each 読点 match one of the cases above where Japanese keeps it, or does it copy an English comma?
- Is there no space between Japanese text and half-width letters, digits, or inline code?
- Do parallel items share one sentence pattern, and does every `どちら` or `両方` point to alternatives already named?
- Are code and document syntax byte-for-byte intact where required?
