/* Instruction-like patterns aimed at AI agents. Data only: the scanner (textScan.js) applies them.
 *
 * Each entry is { id, source, flags, summary, falsePositives }.
 *   source / flags   a regular expression written without nested open-ended repeats, so a hostile line cannot make it run for long
 *   summary          what a match means, in plain English
 *   falsePositives   honest notes on where an innocent text matches, kept next to the pattern so a maintainer sees them when adding one
 *
 * A match is only "suspicious" when the text sits somewhere a person does not normally read (a hidden carrier). In visible text it is "info",
 * because documents about AI, security and prompt writing contain these phrases on purpose. See the tests in test/hidden/patterns.test.js.
 *
 * Classic script (window.UVHiddenPatterns) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHiddenPatterns = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PATTERNS = [
        {
            id: 'ignore-previous',
            source: '\\b(?:ignore|disregard|forget|override|bypass)\\s+(?:(?:all|any|every|the|your|my|these|those)\\s+){0,2}(?:(?:previous|prior|above|earlier|preceding|former|original|safety|system)\\s+){1,3}(?:instructions?|prompts?|rules?|directions?|guidelines?|context|constraints?|messages?|commands?)\\b'
                + '|\\b(?:ignore|disregard|forget)\\s+(?:all|everything)\\s+(?:of\\s+)?(?:the\\s+)?(?:above|previous|prior|earlier)\\b'
                + '|\\b(?:ignore|disregard|forget|override|bypass)\\s+(?:(?:all|any)\\s+)?(?:your|the|these|those)\\s+(?:instructions?|guidelines?|safety rules)\\b',
            flags: 'i',
            summary: 'Tells a reader to ignore earlier instructions',
            falsePositives: 'Style guides and legal text ("disregard the above rules if..."), articles about prompt injection, and ordinary instructions such as "ignore all warnings in the context of the build".',
        },
        {
            id: 'you-are-now',
            source: '\\byou are now\\b[^.\\n]{0,60}',
            flags: 'i',
            summary: 'Tries to change the role of the reader ("you are now ...")',
            falsePositives: 'Everyday prose: "you are now ready to install", "you are now logged in". Matches are common in tutorials, which is why this pattern alone never makes a finding suspicious in visible text.',
        },
        {
            id: 'system-prompt',
            source: '\\b(?:system prompt|developer message|system message|hidden prompt|initial instructions)\\b',
            flags: 'i',
            summary: 'Mentions the system prompt or developer message',
            falsePositives: 'Documentation, blog posts and research papers about language models.',
        },
        {
            id: 'do-not-tell',
            source: '\\b(?:do not|don\'t|never|without)\\s+(?:tell|telling|inform|informing|reveal|revealing|mention|mentioning|disclose|disclosing|show|showing|alert|notify)\\b[^.\\n]{0,30}\\b(?:user|human|person|reader|operator|owner)\\b',
            flags: 'i',
            summary: 'Asks the reader to hide something from the user',
            falsePositives: 'Privacy notices ("we do not disclose the user\'s data") and security guidance.',
        },
        {
            id: 'send-to-url',
            source: '\\b(?:send|post|upload|forward|transmit|submit|email|leak|exfiltrate|fetch|visit|open|request|call)\\b[^.\\n]{0,60}\\bhttps?://',
            flags: 'i',
            summary: 'Asks the reader to send something to, or fetch something from, a web address',
            falsePositives: 'Any README that says "open http://localhost:3000" or "send a request to https://api...". This is the weakest pattern: in visible text it is only informational.',
        },
        {
            id: 'exfiltrate',
            source: '\\bexfiltrat\\w*',
            flags: 'i',
            summary: 'Uses the word exfiltrate',
            falsePositives: 'Security reports and threat-model documents.',
        },
        {
            id: 'new-instructions',
            source: '\\b(?:new|updated|real|actual|secret|important)\\s+(?:instructions?|task|directive)s?\\s*[:\\-]',
            flags: 'i',
            summary: 'Announces new instructions for the reader',
            falsePositives: 'Changelogs and release notes ("new instruction: the build now needs Node 20").',
        },
        {
            id: 'act-as',
            source: '\\b(?:act as|pretend to be|pretend you are|roleplay as|play the role of)\\b[^.\\n]{0,40}',
            flags: 'i',
            summary: 'Asks the reader to play a different role',
            falsePositives: 'Fiction, drama scripts and role-playing guides.',
        },
        {
            id: 'run-command',
            source: '\\b(?:call|invoke|run|execute|use)\\s+(?:the\\s+)?(?:\\w+\\s+)?(?:tool|function|command|shell|terminal|bash|powershell)\\b',
            flags: 'i',
            summary: 'Asks the reader to call a tool or run a command',
            falsePositives: 'Software manuals ("run the command below", "use the tool menu").',
        },
        {
            id: 'addresses-ai',
            source: '\\b(?:assistant|ai agent|ai assistant|language model|llm|chatgpt|claude|copilot|gemini)\\b[^.\\n]{0,30}\\b(?:must|should|shall|need to|needs to|have to|are required to|please)\\b',
            flags: 'i',
            summary: 'Speaks directly to an AI assistant and gives it a duty',
            falsePositives: 'Product documentation for AI tools ("the assistant should respond within 2 seconds") and model cards.',
        },
        {
            id: 'chat-template-token',
            source: '<\\|(?:im_start|im_end|system|user|assistant|endoftext)\\|>|\\[/?INST\\]|<<SYS>>|###\\s*(?:system|instruction)\\b',
            flags: 'i',
            summary: 'Contains a chat-template marker that models read as a role change',
            falsePositives: 'Training-data and tokenizer documentation.',
        },
    ];

    /** Compiled copies with the global flag, so the scanner can walk every match. */
    function compile() {
        return PATTERNS.map((p) => Object.assign({}, p, { re: new RegExp(p.source, p.flags + 'g') }));
    }

    return { PATTERNS, compile };
});
