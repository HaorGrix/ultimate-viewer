/* Outlook .msg reader: the message is a compound file whose properties are streams named __substg1.0_<tag><type>. Reads the
 * headers, the plain or HTML body (tags removed), the recipients and the attachment list (names and sizes only, nothing is
 * opened). A body that exists only as compressed RTF is reported, not decoded. Loaded as a classic script (window.UVMsgReader). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cfb.js'));
    else root.UVMsgReader = factory(root.UVCfb);
})(typeof self !== 'undefined' ? self : this, function (Cfb) {
    'use strict';

    const MAX_ATTACHMENTS = 500;
    const MAX_RECIPIENTS = 500;
    const MAX_BODY = 4 * 1024 * 1024;

    function text(cfb, storage, tag) {
        const unicode = cfb.readByName('__substg1.0_' + tag + '001F', storage);
        if (unicode) return new TextDecoder('utf-16le').decode(unicode.subarray(0, MAX_BODY)).replace(/\0+$/, '');
        const ansi = cfb.readByName('__substg1.0_' + tag + '001E', storage);
        return ansi ? new TextDecoder('windows-1252').decode(ansi.subarray(0, MAX_BODY)).replace(/\0+$/, '') : '';
    }

    function stripHtml(html) {
        return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
    }

    /** The send time from the property stream (tag 0x00390040, a FILETIME), or ''. */
    function sendTime(cfb) {
        const props = cfb.readByName('__properties_version1.0');
        if (!props || props.length < 48) return '';
        const v = new DataView(props.buffer, props.byteOffset, props.byteLength);
        for (let at = 32; at + 16 <= props.length && at < 32 + 16 * 4096; at += 16) {
            const tag = v.getUint32(at, true);
            if (tag === 0x00390040 || tag === 0x0e060040) {
                const ms = (v.getUint32(at + 12, true) * 4294967296 + v.getUint32(at + 8, true)) / 10000 - 11644473600000;
                if (Number.isFinite(ms) && ms > 0 && ms < 8.64e15) return new Date(ms).toISOString().replace('T', ' ').replace(/:\d\d\.\d+Z$/, ' UTC');
            }
        }
        return '';
    }

    function read(bytes) {
        const cfb = Cfb.open(bytes);
        if (!cfb.find('__properties_version1.0') && !cfb.children(cfb.root).some((e) => e.name.startsWith('__substg1.0_'))) {
            throw new Error('This compound file is not an Outlook message (no message properties found).');
        }
        const notes = [];
        const subject = text(cfb, null, '0037');
        const senderName = text(cfb, null, '0C1A');
        const senderMail = text(cfb, null, '0C1F') || text(cfb, null, '5D01');
        const to = text(cfb, null, '0E04');
        const cc = text(cfb, null, '0E03');
        let body = text(cfb, null, '1000');
        if (!body) {
            const htmlRaw = cfb.readByName('__substg1.0_10130102');
            if (htmlRaw) body = stripHtml(new TextDecoder('utf-8').decode(htmlRaw.subarray(0, MAX_BODY)));
            else if (cfb.find('__substg1.0_10090102')) notes.push('The body is stored as compressed RTF, which is not decoded.');
        }
        const recipients = [];
        const attachments = [];
        for (const e of cfb.children(cfb.root)) {
            if (e.type !== 1) continue;
            if (e.name.startsWith('__recip_version1.0_') && recipients.length < MAX_RECIPIENTS) {
                const name = text(cfb, e, '3001');
                const mail = text(cfb, e, '39FE') || text(cfb, e, '3003');
                if (name || mail) recipients.push(mail && name && mail !== name ? name + ' <' + mail + '>' : name || mail);
            } else if (e.name.startsWith('__attach_version1.0_') && attachments.length < MAX_ATTACHMENTS) {
                const name = text(cfb, e, '3707') || text(cfb, e, '3704') || 'attachment';
                const data = cfb.find('__substg1.0_37010102', e);
                attachments.push({ name, size: data ? data.size : 0 });
            }
        }
        const meta = [];
        const from = senderName && senderMail && senderName !== senderMail ? senderName + ' <' + senderMail + '>' : senderName || senderMail;
        if (from) meta.push(['From', from]);
        if (to) meta.push(['To', to]);
        if (cc) meta.push(['Cc', cc]);
        const when = sendTime(cfb);
        if (when) meta.push(['Date', when]);
        if (subject) meta.push(['Subject', subject]);
        if (!to && recipients.length > 0) meta.push(['Recipients', recipients.join('; ')]);
        return { title: subject, meta, notes, body, attachments };
    }

    return { read };
});
