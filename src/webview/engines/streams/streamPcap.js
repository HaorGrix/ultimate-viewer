/* Packet capture reader for pcap and pcapng. It shows the file header, the link types, the packet count and a one-line
 * summary of each of the first 500 packets: time, lengths, protocol, source, destination and a short info text.
 * Decoded layers: Ethernet (with VLAN tags), IPv4, IPv6, TCP, UDP, ICMP, ICMPv6, ARP and the question names of DNS.
 * Payloads are not decoded, TCP streams are not reassembled, IPv6 extension headers are not followed, and IP fragments
 * after the first are not parsed. Limits: 5 million records walked, 262,144 bytes per packet. No DOM. Loaded as a classic
 * script (window.UVStreamPcap) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamPcap = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_SHOWN = 500;
    const MAX_RECORDS = 5000000;
    const MAX_PACKET = 262144;

    const LINK_TYPES = { 0: 'BSD loopback', 1: 'Ethernet', 101: 'Raw IP', 105: 'IEEE 802.11 Wi-Fi', 113: 'Linux cooked capture', 127: 'IEEE 802.11 with radiotap', 228: 'Raw IPv4', 229: 'Raw IPv6', 276: 'Linux cooked capture v2' };
    const ICMP = { 0: 'echo reply', 3: 'destination unreachable', 5: 'redirect', 8: 'echo request', 11: 'time exceeded', 12: 'parameter problem' };
    const ICMP6 = { 1: 'destination unreachable', 2: 'packet too big', 3: 'time exceeded', 128: 'echo request', 129: 'echo reply', 133: 'router solicitation', 134: 'router advertisement', 135: 'neighbour solicitation', 136: 'neighbour advertisement' };
    const DNS_TYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 65: 'HTTPS' };

    const ipv4 = (b, at) => b[at] + '.' + b[at + 1] + '.' + b[at + 2] + '.' + b[at + 3];
    const mac = (b, at) => B.hex(b, at, at + 6, ':');

    function ipv6(b, at) {
        const groups = [];
        for (let i = 0; i < 8; i++) groups.push(((b[at + i * 2] << 8) | b[at + i * 2 + 1]).toString(16));
        let best = -1; let bestLen = 0;
        for (let i = 0; i < 8;) {
            if (groups[i] !== '0') { i++; continue; }
            let j = i;
            while (j < 8 && groups[j] === '0') j++;
            if (j - i > bestLen && j - i > 1) { best = i; bestLen = j - i; }
            i = j;
        }
        if (best < 0) return groups.join(':');
        return groups.slice(0, best).join(':') + '::' + groups.slice(best + bestLen).join(':');
    }

    /** First question name of a DNS message at `at`, with the record type, or '' when it does not fit. Compression pointers are followed at most 8 times. */
    function dnsQuestion(b, at, end) {
        if (end - at < 17) return '';
        const isResponse = (b[at + 2] & 0x80) !== 0;
        const questions = (b[at + 4] << 8) | b[at + 5];
        if (!questions) return isResponse ? 'response, no question' : '';
        let pos = at + 12; let name = ''; let hops = 0; let after = -1;
        for (;;) {
            if (pos >= end) return '';
            const len = b[pos];
            if (len === 0) { pos++; break; }
            if ((len & 0xc0) === 0xc0) {
                if (pos + 1 >= end || ++hops > 8) return '';
                if (after < 0) after = pos + 2;
                pos = at + (((len & 0x3f) << 8) | b[pos + 1]);
                continue;
            }
            if (len > 63 || pos + 1 + len > end) return '';
            name += (name ? '.' : '') + B.ascii(b, pos + 1, pos + 1 + len);
            if (name.length > 253) return '';
            pos += 1 + len;
        }
        if (after >= 0) pos = after;
        const type = pos + 2 <= end ? (b[pos] << 8) | b[pos + 1] : 0;
        return (isResponse ? 'response ' : 'query ') + (DNS_TYPES[type] || 'type ' + type) + ' ' + B.clean(name, 100);
    }

    function transport(b, at, end, proto, out) {
        if (proto === 6 && end - at >= 20) {
            const flags = b[at + 13];
            const names = [[0x02, 'SYN'], [0x10, 'ACK'], [0x01, 'FIN'], [0x04, 'RST'], [0x08, 'PSH'], [0x20, 'URG']].filter(([bit]) => flags & bit).map(([, n]) => n);
            out.protocol = 'TCP'; out.src += ':' + ((b[at] << 8) | b[at + 1]); out.dst += ':' + ((b[at + 2] << 8) | b[at + 3]);
            out.info = names.join(' ') || 'no flags';
        } else if (proto === 17 && end - at >= 8) {
            const sp = (b[at] << 8) | b[at + 1]; const dp = (b[at + 2] << 8) | b[at + 3];
            out.protocol = 'UDP'; out.src += ':' + sp; out.dst += ':' + dp;
            out.info = 'length ' + ((b[at + 4] << 8) | b[at + 5]);
            if (sp === 53 || dp === 53 || sp === 5353 || dp === 5353) {
                const q = dnsQuestion(b, at + 8, end);
                if (q) { out.protocol = sp === 5353 || dp === 5353 ? 'mDNS' : 'DNS'; out.info = q; }
            }
        } else if (proto === 1 && end - at >= 2) {
            out.protocol = 'ICMP'; out.info = ICMP[b[at]] || 'type ' + b[at];
        } else if (proto === 58 && end - at >= 2) {
            out.protocol = 'ICMPv6'; out.info = ICMP6[b[at]] || 'type ' + b[at];
        } else out.info = 'IP protocol ' + proto;
    }

    function summarise(b, linkType) {
        const out = { protocol: '', src: '', dst: '', info: '' };
        let at = 0;
        let etherType;
        if (linkType === 1) {
            if (b.length < 14) return Object.assign(out, { protocol: 'Ethernet', info: 'frame shorter than a header' });
            out.src = mac(b, 6); out.dst = mac(b, 0);
            etherType = (b[12] << 8) | b[13]; at = 14;
            for (let tags = 0; (etherType === 0x8100 || etherType === 0x88a8) && tags < 2; tags++) {
                if (b.length < at + 4) return Object.assign(out, { protocol: 'Ethernet', info: 'cut inside a VLAN tag' });
                etherType = (b[at + 2] << 8) | b[at + 3]; at += 4;
            }
        } else if (linkType === 101 || linkType === 228 || linkType === 229) {
            etherType = linkType === 229 || (b[0] >> 4) === 6 ? 0x86dd : 0x0800;
        } else {
            out.protocol = LINK_TYPES[linkType] || 'link type ' + linkType; out.info = 'link layer not decoded';
            return out;
        }
        if (etherType === 0x0806) {
            if (b.length < at + 28) return Object.assign(out, { protocol: 'ARP', info: 'cut' });
            const op = (b[at + 6] << 8) | b[at + 7];
            out.protocol = 'ARP'; out.src = ipv4(b, at + 14); out.dst = ipv4(b, at + 24);
            out.info = op === 1 ? 'who has ' + out.dst + '? tell ' + out.src : op === 2 ? out.src + ' is at ' + mac(b, at + 8) : 'operation ' + op;
        } else if (etherType === 0x0800) {
            if (b.length < at + 20 || (b[at] >> 4) !== 4) return Object.assign(out, { protocol: 'IPv4', info: 'cut or not IPv4' });
            const ihl = (b[at] & 15) * 4;
            const total = (b[at + 2] << 8) | b[at + 3];
            const fragment = ((b[at + 6] & 0x1f) << 8) | b[at + 7];
            out.src = ipv4(b, at + 12); out.dst = ipv4(b, at + 16); out.protocol = 'IPv4';
            const end = Math.min(b.length, total >= ihl ? at + total : b.length);
            if (ihl < 20 || at + ihl > b.length) out.info = 'bad header length';
            else if (fragment) out.info = 'fragment at offset ' + fragment * 8;
            else transport(b, at + ihl, end, b[at + 9], out);
        } else if (etherType === 0x86dd) {
            if (b.length < at + 40 || (b[at] >> 4) !== 6) return Object.assign(out, { protocol: 'IPv6', info: 'cut or not IPv6' });
            out.src = ipv6(b, at + 8); out.dst = ipv6(b, at + 24); out.protocol = 'IPv6';
            const end = Math.min(b.length, at + 40 + ((b[at + 4] << 8) | b[at + 5]));
            const next = b[at + 6];
            if ([6, 17, 58].includes(next)) transport(b, at + 40, end, next, out); else out.info = 'next header ' + next + ' (extension headers not followed)';
        } else {
            out.protocol = 'EtherType 0x' + etherType.toString(16).padStart(4, '0');
            out.info = 'not decoded';
        }
        return out;
    }

    const pad = (n, w) => String(n).padStart(w, '0');

    /** Time text from whole seconds and a fraction of `unitsPerSecond`. */
    function timeText(seconds, fraction, unitsPerSecond) {
        const iso = B.isoDate(seconds * 1000);
        if (!iso) return 'seconds ' + seconds;
        const digits = String(unitsPerSecond).length - 1;
        return iso.slice(0, 19).replace('T', ' ') + '.' + pad(fraction, digits);
    }

    function parseClassic(bytes) {
        const m = B.model('Packet capture (pcap)');
        const magic = B.view(bytes).getUint32(0, false);
        const table = { 0xa1b2c3d4: [false, 1e6], 0xd4c3b2a1: [true, 1e6], 0xa1b23c4d: [false, 1e9], 0x4d3cb2a1: [true, 1e9] };
        const [little, unit] = table[magic];
        if (bytes.length < 24) throw new RangeError('truncated');
        const dv = B.view(bytes);
        const link = dv.getUint32(20, little);
        const snaplen = dv.getUint32(16, little);
        const shown = [];
        let at = 24; let count = 0; let note = '';
        while (at + 16 <= bytes.length && count < MAX_RECORDS) {
            const sec = dv.getUint32(at, little); const frac = dv.getUint32(at + 4, little);
            const incl = dv.getUint32(at + 8, little); const orig = dv.getUint32(at + 12, little);
            if (incl > MAX_PACKET || incl > orig + 65535) { note = 'A packet header at byte ' + at + ' has an impossible length (' + incl + '); reading stopped there.'; break; }
            if (at + 16 + incl > bytes.length) { note = 'The last packet is cut short (the capture was interrupted or the file is truncated).'; count++; break; }
            if (count < MAX_SHOWN) {
                const s = summarise(bytes.subarray(at + 16, at + 16 + incl), link);
                shown.push([String(count + 1), timeText(sec, frac, unit), incl + (orig !== incl ? ' of ' + orig : ''), s.protocol, s.src, s.dst, s.info]);
            }
            count++; at += 16 + incl;
        }
        if (!note && at < bytes.length && count < MAX_RECORDS) note = (bytes.length - at) + ' bytes at the end are too short to be a packet.';
        if (count >= MAX_RECORDS) note = 'Counting stopped at ' + MAX_RECORDS + ' packets.';
        m.rows.push(['Format', 'pcap, ' + (unit === 1e9 ? 'nanosecond' : 'microsecond') + ' timestamps, ' + (little ? 'little' : 'big') + '-endian'],
            ['Version', dv.getUint16(4, little) + '.' + dv.getUint16(6, little)], ['Link type', link + ' (' + (LINK_TYPES[link] || 'unknown') + ')'],
            ['Snapshot length', String(snaplen)], ['Packets', String(count)], ['Size', B.formatBytes(bytes.length)]);
        return { m, shown, count, note, link };
    }

    function parseNg(bytes) {
        const m = B.model('Packet capture (pcapng)');
        const dv = B.view(bytes);
        const bom = dv.getUint32(8, true);
        const little = bom === 0x1a2b3c4d;
        if (!little && dv.getUint32(8, false) !== 0x1a2b3c4d) throw new Error('The pcapng byte-order marker is not valid.');
        const iface = [];
        const shown = []; let count = 0; let at = 0; let note = ''; let blocks = 0; let version = '';
        while (at + 12 <= bytes.length && blocks < MAX_RECORDS) {
            const type = dv.getUint32(at, little); const len = dv.getUint32(at + 4, little);
            if (len < 12 || len % 4 || len > bytes.length - at) { note = len < 12 || len % 4 ? 'A block at byte ' + at + ' has an invalid length; reading stopped there.' : 'The last block is cut short (the capture was interrupted or the file is truncated).'; break; }
            const body = at + 8;
            blocks++;
            if (type === 0x0a0d0d0a && !version) version = dv.getUint16(body + 4, little) + '.' + dv.getUint16(body + 6, little);
            else if (type === 1 && len >= 20) {
                const link = dv.getUint16(body, little);
                let units = 1e6;
                for (let o = body + 8; o + 4 <= at + len - 4;) {
                    const code = dv.getUint16(o, little); const olen = dv.getUint16(o + 2, little);
                    if (code === 0) break;
                    if (code === 9 && olen >= 1 && o + 5 <= bytes.length) { const r = bytes[o + 4]; units = r & 0x80 ? 2 ** (r & 0x7f) : 10 ** Math.min(r, 15); }
                    o += 4 + Math.ceil(olen / 4) * 4;
                }
                iface.push({ link, units });
            } else if ((type === 6 && len >= 32) || (type === 3 && len >= 16)) {
                const enhanced = type === 6;
                const id = enhanced ? dv.getUint32(body, little) : 0;
                const info = iface[id] || { link: 1, units: 1e6 };
                const captured = enhanced ? dv.getUint32(body + 12, little) : Math.min(dv.getUint32(body, little), len - 16);
                const orig = enhanced ? dv.getUint32(body + 16, little) : dv.getUint32(body, little);
                const dataAt = body + (enhanced ? 20 : 4);
                if (captured <= MAX_PACKET && dataAt + captured <= at + len) {
                    if (count < MAX_SHOWN) {
                        const s = summarise(bytes.subarray(dataAt, dataAt + captured), info.link);
                        let when = 'no timestamp';
                        if (enhanced) {
                            const ticks = dv.getUint32(body + 4, little) * 4294967296 + dv.getUint32(body + 8, little);
                            const seconds = Math.floor(ticks / info.units);
                            when = timeText(seconds, Math.round(((ticks - seconds * info.units) / info.units) * 1e6), 1e6);
                        }
                        shown.push([String(count + 1), when, captured + (orig !== captured ? ' of ' + orig : ''), s.protocol, s.src, s.dst, s.info]);
                    }
                    count++;
                }
            }
            at += len;
        }
        if (!note && at < bytes.length && blocks < MAX_RECORDS) note = (bytes.length - at) + ' bytes at the end are too short to be a block.';
        if (blocks >= MAX_RECORDS) note = 'Counting stopped at ' + MAX_RECORDS + ' blocks.';
        m.rows.push(['Format', 'pcapng, ' + (little ? 'little' : 'big') + '-endian'], ['Version', version || 'unknown'],
            ['Interfaces', iface.map((i, n) => n + ': ' + i.link + ' (' + (LINK_TYPES[i.link] || 'unknown') + ')').join('; ') || 'none described'],
            ['Packets', String(count)], ['Blocks', String(blocks)], ['Size', B.formatBytes(bytes.length)]);
        return { m, shown, count, note };
    }

    function parsePcap(bytes) {
        if (bytes.length < 12) throw new RangeError('truncated');
        const first = B.view(bytes).getUint32(0, false);
        const r = first === 0x0a0d0d0a ? parseNg(bytes) : [0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(first) ? parseClassic(bytes) : null;
        if (!r) throw new Error('The file does not start with a pcap or pcapng signature.');
        if (r.note) r.m.notes.push(r.note);
        B.addTable(r.m, 'First ' + Math.min(MAX_SHOWN, r.count) + ' packets', ['No.', 'Time (UTC)', 'Length', 'Protocol', 'Source', 'Destination', 'Info'], r.shown, r.shown.length,
            'One line per packet from the link, network and transport headers. DNS shows the first question name only.');
        if (r.count > MAX_SHOWN) r.m.notes.push('Only the first ' + MAX_SHOWN + ' of ' + r.count + ' packets are listed.');
        r.m.notes.push('Packet payloads are not decoded and TCP streams are not reassembled. Layers other than Ethernet, IPv4, IPv6, TCP, UDP, ICMP, ARP and DNS names are listed as "not decoded".');
        return r.m;
    }

    return { parsePcap, summarise, dnsQuestion, ipv6, MAX_SHOWN };
});
