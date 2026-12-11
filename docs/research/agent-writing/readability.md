# Readability science and AI slop: writing rules for Denrei agent prose

Scope: the research slice on how people read web and work text, and what makes AI-written text tiring and untrusted. Structure, length per object type and other apps are covered by the other slices. Where a claim is my judgment it is marked **Opinion**. Where a source is secondary or a complaint it is marked.

## 1. TL;DR

- Put the answer or the decision first. Readers stop after the first lines; NN/g found people scan, and skipped text is lost text. [3][5]
- Write one idea per paragraph, two to four sentences. The first words of a paragraph carry it. [3]
- Keep sentences near 15 to 20 words on average and under about 25. Plain-language and controlled-English guides agree on this range; no large trial isolates it for adults. [7][8][9][10][15]
- Use short, common words. Cut "simply", "just", "easy", "easily", "quickly", "robust", "seamless". They add opinion, not facts. [25][26][3]
- Use headings that name the content ("Rollout risk"), not clever ones. Use bold for the one thing to act on. [3][5]
- Use a list for parallel items only, never for a chain of reasoning. [5][27]
- Never write filler openers, closers or flattery: "Certainly!", "Great question", "In summary", "I hope this helps". [1][29]
- Say what is known, what is not, and how it was checked. Do not hedge in fog ("may potentially", "in some cases"). [1]
- Use no adjective the reader cannot check: "powerful", "elegant", "comprehensive". Give the number or the name. [1][3]
- Re-read every text for AI tells before it is saved. The tells are patterns, and a cluster of them matters more than any one word. [1][33]

## 2. Findings

### 2.1 Cognitive load and reading

- Cognitive load theory (Sweller, late 1980s) splits load into intrinsic (the topic), extraneous (how it is presented) and germane (learning). Writers control only the extraneous part. Goal: cut extraneous load so working memory goes to the content. [18]
- Extraneous load matters most when intrinsic load is already high, because the two add up. An issue about a hard migration needs plainer wording than a note about a label color. [18] **Opinion** on the application.
- The direct test on wording is thin. Clarity of text is treated as one source of extraneous load in the literature. I did not find a study that isolates wording changes on reading comprehension. [18]
- NN/g's 1997 usability test (Morkes and Nielsen) compared four versions of one site. The concise version scored 58 percent better on usability, the scannable version 47 percent better, the objective (non-promotional) wording 27 percent better, and the combined version 124 percent better. The authors say promotional language "imposes a cognitive burden" because readers must filter the hype to reach the facts. [3]

### 2.2 Plain language standards

- US Federal Plain Language Guidelines (plainlanguage.gov, 2011 archived text): active voice, short sentences, average about 20 words and no sentence over about 40. [7] The live plainlanguage.gov page was not reachable in this research; the archived text is the source.
- OPM's plain-language guidance gives 15 to 20 words on average. [8]
- GOV.UK: the main purpose is to give information, and "there's no excuse for putting unnecessarily complicated writing in the way". [11] Secondary council guides that follow GOV.UK practice tell writers to front-load key words and use short, familiar words. [12][13]
- ISO 24495-1:2023 (Plain language, Part 1: governing principles and guidelines) is the international standard. Its first principle is that readers get what they need. Its full text is paid; I did not read it. [14]
- The US Plain Writing Act and GOV.UK both ask for the reader's need first and the sentence second. **Opinion** that this order is the right default for agent text.

### 2.3 Controlled English (ASD-STE100)

- ASD-STE100 (Simplified Technical English) is a free aerospace standard for maintenance text. It limits vocabulary to approved words and fixes one instruction per sentence. [9]
- Secondary summaries give a 20-word limit for procedures and 25 words for descriptive text. Check the official issue before quoting the exact numbers. [10]
- Relevance for Denrei: an issue or runbook step is a procedure. Use the 20-word limit there, and about 25 elsewhere. [10] **Opinion** on the mapping.

### 2.4 Sentence and paragraph length

- Oslo Metropolitan University study (screen-reader users, web content): highest comprehension and lowest workload at 16 to 20 words per sentence. The sample is blind users, so transfer to sighted readers is not proven. [15]
- A 2023 PLoS ONE study shows adults judge sentence length by counting lines, not words. Use the line count of the text as a fast check. [16]
- Readability formulas (Flesch and similar) are moderate to poor predictors of reading ease, per a 2025 arXiv review. Use them to find outliers, not as the goal. [17]
- A figure attributed to the American Press Institute (via a vendor help page, [34]): 14 words for 90 percent comprehension, under 10 percent at 43 words. I could not verify the original. Do not quote it.

### 2.5 How people scan

- Nielsen Norman Group (1997): 79 percent of test users scanned every new page; 16 percent read word by word. Pages need highlighted keywords, meaningful subheadings, bulleted lists, one idea per paragraph, the conclusion first, and about half the word count of conventional text. [3]
- F-pattern (NN/g, 2006; reviewed 2026): users read the top line, a shorter second bar, then the left edge. First lines and first words get the most fixations. The pattern holds on desktop and mobile, and mirrors in Arabic. [4]
- Other patterns: layer-cake (read headings only), spotted (hunt for one word), marking (keep the eyes on one spot). Headings must therefore carry the meaning alone. [4]
- NN/g 2025 on genAI output: broad chat tools were more scannable than product-embedded AI features, because embedded lists "lacked indentation and bold" and looked like paragraphs. Users wanted the answer first and a short summary. [5]
- NN/g: users read about 20 percent of the words on a page (cited through [5]). Every word that does not help is a cost.

### 2.6 Formatting: what helps and what hurts

- Helps: short headings that are findable, bold for the key term, lists for parallel items, a table for a comparison of three or more items on the same attributes, code blocks for commands and identifiers. [3][5]
- Hurts: a list that carries a chain of "because" and "therefore" reasoning, because the links are lost. **Opinion**. No controlled study found; the essay [27] and user complaints [28][29] point the same way.
- Hurts: headings on every two sentences, bold on many phrases, nested bullets three levels deep. Bold everywhere erases the signal. **Opinion** from NN/g's emphasis guidance [3][5].
- Hurts: a summary at the end that repeats the top. Put it first, or cut it. [1][5]
- The NN/g genAI test found the inverted pyramid (answer first, detail after) the format users praised most. [5]
- A 2025 preprint finds models given "no markdown" still emit em dashes; the em dash is a fine-tuning fingerprint, not a readability defect. A ban on em dashes makes models swap all punctuation for commas. Do not ban em dashes in the skill; limit them. [23] (preprint, not peer reviewed)

### 2.7 Vocabulary and AI slop: evidence

- Kobak et al. (Science Advances, July 2025; arXiv 2406.07016) measured excess vocabulary in 15 million PubMed abstracts from 2010 to 2024. They estimate at least 13.5 percent of 2024 abstracts were LLM-processed (the earlier version said 10 percent). Overused words include "delves", "showcasing", "underscores", "potential", "findings", "crucial". [21]
- Juzek and Ward (COLING 2025; arXiv 2412.11385) identified 21 focal words whose rise in abstracts is likely LLM-driven, including "delve". They found no support for architecture or training data as the cause; the RLHF evidence was mixed. [20]
- Sharma et al. (ICLR 2024; arXiv 2310.13548, Anthropic): five assistants showed sycophancy on free-form tasks; human preference data sometimes favors agreeable answers. This is the basis for flattery and "You're right" patterns. [22][24]
- Humans cannot reliably spot AI text. A 2025 preprint found lay readers at about chance. Do not rely on a reader to catch slop; design it out. [1]
- Wikipedia's WikiProject AI Cleanup guide (current snapshot, October 2026) says the signs are "observations, not rules", that no single sign proves AI use, and that the tells can be reduced without fixing the real problem. [1]
- Regression to the mean: LLMs replace specific facts with generic, positive, important-sounding statements. A specific number, date or name is therefore the best human signal. [1] **Opinion** on the implication.

### 2.8 Complaints about AI-written docs, tickets and PRs

- NN/g genAI study: participants said "That's a lot of info for just yes or no", "a lot of fluff", "very chatty", and asked for a "TLDR". This is direct user evidence. [5]
- A developer forum thread complains that chat models over-produce bullets. This is a complaint, not a measurement. [28]
- A Julia community thread "I don't want to read LLM output" collects the same complaint. [29]
- Reviewers "stop reading" PR descriptions that only summarize the diff. A vendor says reviewers need scope, the risky part, what was checked and what was not. This is a vendor view. [30]
- A 2025 study on cleaning PR training data says descriptions with subjective messages or excess implementation detail often miss the main change. [31] The 2024 Copilot-for-PR study finds developers add their own text on top of generated text. [32]

## 3. Recommended structure for Denrei

Rules apply to every agent-written field: issue body, comment, epic summary, wiki page, PR description, status report.

| Element | Rule | Target |
|---|---|---|
| First line | The answer, decision, or state. A verb or a fact. | 1 sentence, under 20 words |
| Paragraph | One idea. The idea in the first 6 words. | 2 to 4 sentences, under 80 words |
| Sentence | Subject, verb, object. Active voice. | Average 15 to 20 words; over 25 is a defect |
| Heading | Names the content. Sentence case. | 2 to 5 words; no question marks, no puns |
| List | Parallel items only. Each item starts with the key word. | 3 to 7 items |
| Bold | One key term or the action | At most 1 per paragraph |
| Code | Commands, paths, ids, error text | Always in code format |
| Table | Three or more items compared on the same attributes | Under 6 columns |

Object-specific templates (word counts are **Opinion**, based on the scanning findings above):

- Issue body: "Problem" (one paragraph), "Expected" (one sentence), "Steps" (numbered), "Done when" (checklist). 80 to 200 words. Leave out background the reader already has.
- Comment: state the change, the reason in one sentence, and the next action. 1 to 4 sentences. No greeting, no sign-off.
- Epic summary: the outcome in one sentence, then the open risk. 2 to 4 sentences.
- PR description: "Scope" (what changed), "Risk" (what could break), "Checked" (commands and results), "Not checked" (gaps). 60 to 150 words. Link the issue; do not repeat its body.
- Wiki page: the fact first, then the detail in short sections. Use a heading for each question a reader asks.
- Status report: the Done, In progress and Next table, then a short risk list. No prose recap. (Denrei workflow rule.)

Leave out: the restated question, the opening "This PR...", the closing "Let me know if...", the recap of what was just written, and any section the reader did not ask for.

## 4. Anti-patterns and user complaints

Rules are listed in section 6; the banned-pattern table with rewrites is in section 7.

Evidence-backed:
- Promotional and hype words cost usability (NN/g 27 percent). [3]
- Dense, unbroken, unscannable text is skipped. [3][5]
- Lists without spacing or bold read as paragraphs. [5]
- Chatty openers and closers, and offers of more help after every answer. [5][28][29]
- Summaries that repeat the text. [1][5]

Opinion:
- Bullets that replace the argument. A list cannot say "because". Write the sentence.
- Headings and bold used as decoration. Each one must help a scanner.

## 5. How other apps do it

Not covered in this slice. The other slices own tool-by-tool practice. Nothing in this research was fetched from Linear, Jira, GitHub, Notion or Shortcut.

## 6. Compact rule list (25 rules or fewer)

1. Answer or decide first; the reader stops early. [3][5]
2. One idea per paragraph; two to four sentences.
3. Average sentence 15 to 20 words; none over 25 words. [9][10][15]
4. One instruction per sentence in steps.
5. Active voice; name the actor.
6. Short common words. Replace the long word when a short one carries the meaning. [7][11]
7. Cut "simply", "just", "easy", "easily", "quick", "properly", "carefully". [26]
8. No hype or intensifiers: "robust", "seamless", "powerful", "comprehensive", "crucial", "vital". [1][3]
9. No stacked synonyms ("due and payable"). Use one term per concept, the same term every time. [7]
10. Headings name the content, sentence case, 2 to 5 words. [3][4]
11. Bold at most one term per paragraph.
12. Lists only for parallel items; never for reasoning. [27]
13. Tables only for three or more items on shared attributes.
14. Code format for commands, paths, ids and error text.
15. Give the number, name, date or command instead of an adjective.
16. State what was checked and what was not. Do not hedge in fog.
17. No opener that restates the question or praises it.
18. No closer that offers more help, asks "Would you like...", or says "I hope this helps".
19. No "In summary", "In conclusion", "Overall". The first line carries the summary. [1]
20. No "not X, but Y" constructions used as a hook.
21. No rule-of-three lists written to sound complete; list what exists. [1]
22. Use the object's template (section 3) and drop empty sections.
23. Cut every word that does not change the reader's next action. [5]
24. Limit em dashes to where a comma or colon fails; never ban punctuation. [23]
25. Read the finished text once as the reader who has five minutes. Cut until nothing is skipped. (Opinion)

## 7. Banned patterns and plain rewrites

Words and phrases below come from the Wikipedia AI-cleanup word lists [1], Google developer style [25][26], or are Opinion where marked.

| Banned | Plain rewrite |
|---|---|
| "delve into" | "look at" or name the thing: "Look at the retry logic" |
| "serves as" / "stands as" / "functions as" | "is" |
| "is a testament to" / "is a reminder of" | Give the fact that shows it |
| "plays a vital role" / "a crucial role" | Say what the role does |
| "underscores its importance" / "highlights" | State the consequence |
| "pivotal" / "crucial" / "vital" / "key" (as hype) | Say why it matters, or cut |
| "showcase" | "show" |
| "leverage" (verb) | "use" |
| "foster" / "cultivate" / "enhance" | "help", "improve", or the specific change |
| "garner" | "get" |
| "boasts" / "features" (for has) | "has" |
| "landscape" (abstract), "tapestry", "journey" | Name the field or cut |
| "robust", "seamless", "comprehensive", "powerful" | Give the measure: "retries three times" |
| "intricate", "meticulous", "nuanced" | Describe the detail |
| "align with" / "resonate with" | "match" or "agree with" |
| "in connection with" / "associated with" / "connected to" | Name the relationship: "owns", "reports to", "calls" |
| "maintains an active presence" | Cut |
| "Industry reports", "experts argue", "observers have cited" | Name the source, or cut the claim |
| "While specific details are limited" / "based on available information" | State the gap: "The log does not show the cause." |
| "Despite these challenges, ..." | Name the challenge and the action |
| "In summary", "In conclusion", "Overall" | Start with the summary; delete the closer |
| "Certainly!", "Of course!", "You're absolutely right!", "Great question" | Delete. Start with the answer. |
| "I hope this helps", "Let me know if...", "Would you like...?" | Delete, or ask one concrete question |
| "as an AI language model", "up to my last update" | Delete. State the date of the data. |
| "not just X, but also Y", "not X, but Y", "It's not X, it's Y" | State Y |
| "simply", "just", "easy", "easily", "quickly" | Delete; show the steps |
| "properly", "carefully", "thoroughly" | Say the check: "run the test suite" |
| "This PR..." / "This issue..." opener | Start with the change or the problem |
| Em dash used as a comma, colon or parenthesis (Opinion) | Use the comma, colon or parentheses; keep an em dash only where it is the clearest mark |
| Bold on several phrases in one paragraph | One bold term at most |
| Headings with a question or a pun | A noun phrase: "Rollout risk" |
| Bullets with no shared shape or a run-on sentence in each | One sentence per bullet, same grammar |
| Three synonyms in a row ("clear, concise, and comprehensive") | One precise word |
| Hedge stacks ("may potentially", "could possibly") | One hedge, or none: "may" |
| Closing summary of the text just written | Cut |

Sentence-level patterns to fix on sight:
- A sentence that opens with a gerund phrase and adds a claim about significance ("Ensuring stability, the team...") becomes two sentences: the fact, then the action.
- A paragraph that ends on an abstract benefit ("which improves the overall experience") loses that clause.

## 8. Sources

1. Wikipedia, "Wikipedia:Signs of AI writing" (WikiProject AI Cleanup; snapshot dated October 2026): https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing
2. TechCrunch, on the Wikipedia guide (secondary, Nov 2025): https://techcrunch.com/2025/11/20/the-best-guide-to-spotting-ai-writing-comes-from-wikipedia/
3. Nielsen Norman Group, "How Users Read on the Web" (Morkes and Nielsen, 1997): https://www.nngroup.com/articles/how-users-read-on-the-web/
4. Nielsen Norman Group, "F-Shaped Pattern For Reading Web Content" (2006; reviewed Aug 2026): https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/
5. Nielsen Norman Group, "Product-Specific GenAI Needs to Write for the Web" (April 2025): https://www.nngroup.com/articles/genai-write-for-the-web/
6. Nielsen Norman Group, "How Little Do Users Read?" (linked from [5]): https://www.nngroup.com/articles/how-little-do-users-read/
7. Federal Plain Language Guidelines (2011, archived copy at plainlanguage.gov): https://webarchive.library.unt.edu/web/20120915090932/http:/www.plainlanguage.gov/howto/guidelines/FederalPLGuidelines/TOC.cfm
8. US Office of Personnel Management, plain language (secondary for the 15 to 20 word figure): https://www.opm.gov/PlainLanguage/
9. ASD-STE100 Simplified Technical English, "About": https://asd-ste100.org/about_STE.html
10. Skybrary, "Simplified Technical English (STE)" (secondary for 20 and 25 word limits): https://skybrary.aero/articles/simplified-technical-english-ste
11. GOV.UK, "Writing for GOV.UK": https://www.gov.uk/guidance/content-design/writing-for-gov-uk
12. West Northamptonshire Council, content design guide, "writing web" (secondary): https://www.westnorthants.gov.uk/content-design-guide/writing-web
13. Suffolk County Council, "Writing for the website" (secondary, defines front-loading): https://www.suffolk.gov.uk/about/our-website-and-social-media/content-guidelines/writing-for-the-website
14. ISO 24495-1:2023, Plain language, Part 1: governing principles and guidelines: https://www.iso.org/standard/78907.html
15. Oslo Metropolitan University, sentence length and readability for blind users (16 to 20 words): https://oda.oslomet.no/oda-xmlui/bitstream/handle/10642/9601/bam_kadayat_Impact_of_sentence_length_on_readability_for_blind_users13.pdf
16. "Omit needless words: sentence length perception" (PLoS ONE, 2023): https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9955962/
17. arXiv 2502.11150, review of readability formulas (2025): https://arxiv.org/pdf/2502.11150
18. Wikipedia, "Cognitive load" (summary of Sweller's theory; secondary): https://en.wikipedia.org/wiki/Cognitive_load
19. Google Developers, "Voice and tone" (secondary wording list): https://developers.google.com/style/tone
20. Juzek and Ward, "Why Does ChatGPT Delve So Much?" (COLING 2025; arXiv 2412.11385): https://arxiv.org/abs/2412.11385 and https://preview.aclanthology.org/setup/2025.coling-main.426
21. Kobak et al., "Delving into LLM-assisted writing in biomedical publications through excess vocabulary" (Science Advances, July 2025; arXiv 2406.07016): https://arxiv.org/abs/2406.07016
22. Sharma et al., "Towards Understanding Sycophancy in Language Models" (ICLR 2024; arXiv 2310.13548): https://arxiv.org/abs/2310.13548
23. Freeburg, "The Last Fingerprint: How Markdown Training Shapes LLM Prose" (arXiv preprint 2603.27006, March 2026; not peer reviewed): https://www.alphaxiv.org/abs/2603.27006
24. Anthropic, "Towards understanding sycophancy in language models": https://www.anthropic.com/research/towards-understanding-sycophancy-in-language-models
25. Google Developers, "Voice and tone" (avoid "simply", "easy"): https://developers.google.com/style/tone
26. Google Developers, "Write inclusive documentation" (flags "simple", "easy", "quick", "careful", "proper"): https://developers.google.com/style/inclusive-documentation
27. PopularAI, "How list formatting makes ChatGPT-style writing easy to spot" (essay; opinion): https://www.popularai.org/p/how-list-formatting-makes-chatgpt-style-writing-easy-to-spot
28. OpenAI Developer Community, "Excessive Bullet Point Formatting Issue in ChatGPT Responses" (user complaint): https://community.openai.com/t/excessive-bullet-point-formatting-issue-in-chatgpt-responses/1097391
29. Julia Discourse, "I don't want to read LLM output" (user complaint): https://discourse.julialang.org/t/i-don-t-want-to-read-llm-output/139244/80
30. Qodo, "PR summary quality and PR description generation" (vendor view): https://www.qodo.ai/glossary/what-is-pr-summary-quality-and-pr-description-generation/
31. arXiv 2505.01120, "Evaluating the Impact of Data Cleaning on the Quality of Generated Pull Request Descriptions" (2025): https://arxiv.org/pdf/2505.01120
32. arXiv 2402.08967, "Generative AI for Pull Request Descriptions: Adoption, Impact, and Developer Interventions" (2024): https://arxiv.org/pdf/2402.08967
33. The Decoder, on an NYU and UT Austin study of LLM sentence-level patterns (2026; secondary, not read in original): https://the-decoder.com/researchers-find-six-patterns-that-make-ai-text-so-exhausting-to-read/
34. Siteimprove help article citing the American Press Institute sentence-length figures (secondary, unverified): https://help.siteimprove.com/support/solutions/articles/80000447968
