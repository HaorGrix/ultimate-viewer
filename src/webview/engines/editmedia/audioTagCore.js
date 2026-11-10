/* Audio tag editing, one entry point for mp3, flac, m4a, ogg, opus, wav and aiff. `read` reports the common tags and the cover
 * picture; `write` returns the bytes of a new file with the edits applied and the audio data unchanged. Nothing is written
 * over the original: the page saves the result as a new file. Loaded as a classic script (window.UVAudioTags) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./tagsBytes.js'), require('./tagsId3.js'), require('./tagsVorbis.js'), require('./tagsOgg.js'), require('./tagsMp4.js'), require('./tagsRiff.js'));
    } else {
        root.UVAudioTags = factory(root.UVTagsBytes, root.UVTagsId3, root.UVTagsVorbis, root.UVTagsOgg, root.UVTagsMp4, root.UVTagsRiff);
    }
})(typeof self !== 'undefined' ? self : this, function (B, Id3, Vorbis, Ogg, Mp4, Riff) {
    'use strict';

    const EXTENSIONS = ['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav', 'aiff'];
    const ALL_FIELDS = ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'];
    const FIELD_LABELS = { title: 'Title', artist: 'Artist', album: 'Album', year: 'Year', track: 'Track', genre: 'Genre', comment: 'Comment' };

    /** Which tag fields and whether a cover picture the format can hold. */
    function capabilities(ext) {
        switch (ext) {
        case 'aiff': return { fields: Riff.AIFF_FIELDS, picture: false };
        case 'mp3': case 'flac': return { fields: ALL_FIELDS, picture: true };
        case 'm4a': return { fields: ALL_FIELDS, picture: true };
        default: return { fields: ALL_FIELDS, picture: false };
        }
    }

    function check(ext, bytes) {
        if (!EXTENSIONS.includes(ext)) throw new B.TagError('Tags of ".' + ext + '" files are not edited.');
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new B.TagError('The file is empty.');
        if (bytes.length > B.MAX_FILE_BYTES) throw new B.TagError('The file is larger than 256 MB, which is the most this editor rewrites.');
    }

    function read(ext, bytes) {
        check(ext, bytes);
        const out = ext === 'mp3' ? Id3.read(bytes)
            : ext === 'flac' ? Vorbis.readFlac(bytes)
                : ext === 'ogg' || ext === 'opus' ? Ogg.read(bytes, ext)
                    : ext === 'm4a' ? Mp4.read(bytes)
                        : Riff.read(bytes, ext === 'wav' ? 'wav' : 'aiff');
        return Object.assign(out, { capabilities: capabilities(ext) });
    }

    /** edits: { tags: { field: text }, picture: undefined | null | { mime, data } }. */
    function write(ext, bytes, edits) {
        check(ext, bytes);
        const cap = capabilities(ext);
        const tags = {};
        for (const [field, value] of Object.entries((edits && edits.tags) || {})) {
            if (!ALL_FIELDS.includes(field)) throw new B.TagError('"' + field + '" is not a tag this editor knows.');
            if (!cap.fields.includes(field)) throw new B.TagError('A .' + ext + ' file cannot store the ' + field + ' tag.');
            tags[field] = value;
        }
        if (edits && edits.picture !== undefined && !cap.picture) throw new B.TagError('A .' + ext + ' file cannot hold a cover picture here.');
        const clean = { tags, picture: edits ? edits.picture : undefined };
        const out = ext === 'mp3' ? Id3.write(bytes, clean)
            : ext === 'flac' ? Vorbis.writeFlac(bytes, clean)
                : ext === 'ogg' || ext === 'opus' ? Ogg.write(bytes, clean)
                    : ext === 'm4a' ? Mp4.write(bytes, clean)
                        : Riff.write(bytes, ext === 'wav' ? 'wav' : 'aiff', clean);
        if (out.length > B.MAX_FILE_BYTES + 64 * 1024 * 1024) throw new B.TagError('The result is too large.');
        return out;
    }

    /** Name for the saved copy: "song.mp3" becomes "song-tagged.mp3". */
    function saveName(name, ext) {
        // eslint-disable-next-line no-control-regex
        const base = String(name || 'audio').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'audio';
        return base.slice(0, 180) + '-tagged.' + ext;
    }

    return { EXTENSIONS, ALL_FIELDS, FIELD_LABELS, capabilities, read, write, saveName, TagError: B.TagError };
});
