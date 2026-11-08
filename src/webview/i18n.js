/* Interface translations. English strings are the keys; a missing translation falls back to English.
 * Loaded in the webview as a classic script (window.UVI18n) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DICTIONARY = {
        bn: {
            // SQLite viewer (Bengali needs native review)
            'SQLite database': 'SQLite ডেটাবেস',
            'BLOB, {size}': 'BLOB, {size}',
            'Building the CSV file...': 'CSV ফাইল তৈরি হচ্ছে...',
            'Cancel': 'বাতিল',
            'Cancelled.': 'বাতিল করা হয়েছে।',
            'Cell copied': 'ঘর কপি হয়েছে',
            'Cell value': 'ঘরের মান',
            'Close': 'বন্ধ করুন',
            'Column': 'কলাম',
            'Columns': 'কলামসমূহ',
            'Copy cell': 'ঘর কপি করুন',
            'Copy row': 'সারি কপি করুন',
            'Could not copy': 'কপি করা যায়নি',
            'Data': 'ডেটা',
            'Database objects': 'ডেটাবেসের অবজেক্ট',
            'Default': 'ডিফল্ট',
            'Definition': 'সংজ্ঞা',
            'Export CSV': 'CSV এক্সপোর্ট',
            'Filter rows': 'সারি ফিল্টার করুন',
            'Filter': 'ফিল্টার',
            'Foreign keys': 'ফরেন কি',
            'Hexadecimal preview': 'হেক্সাডেসিমাল প্রিভিউ',
            'Image stored in {name}': '{name}-এ রাখা ছবি',
            'Index': 'ইনডেক্স',
            'Indexes': 'ইনডেক্সসমূহ',
            'Loading...': 'লোড হচ্ছে...',
            'Name': 'নাম',
            'No objects match.': 'কোনো অবজেক্ট মেলেনি।',
            'No rows match the filter.': 'ফিল্টারের সঙ্গে কোনো সারি মেলেনি।',
            'Not null': 'খালি চলবে না',
            'Objects': 'অবজেক্ট',
            'On delete': 'মুছলে',
            'On table {table}.': '{table} টেবিলে।',
            'On update': 'বদলালে',
            'Primary key': 'প্রাইমারি কি',
            'Query result': 'কোয়েরির ফলাফল',
            'Read-only. One SELECT, WITH, VALUES, EXPLAIN or read-only PRAGMA statement. At most {n} rows are shown.': 'শুধু পড়ার জন্য। একটি SELECT, WITH, VALUES, EXPLAIN বা শুধু-পড়ার PRAGMA স্টেটমেন্ট। সর্বোচ্চ {n} টি সারি দেখানো হয়।',
            'Reading the database took too long.': 'ডেটাবেস পড়তে অনেক সময় লেগেছে।',
            'References': 'রেফারেন্স',
            'Row copied': 'সারি কপি হয়েছে',
            'Row {row}, column {name}': 'সারি {row}, কলাম {name}',
            'Rows per page': 'প্রতি পৃষ্ঠায় সারি',
            'Rows {from} to {to} of {total}': '{total} টির মধ্যে {from} থেকে {to} নম্বর সারি',
            'Rows {from} to {to}': '{from} থেকে {to} নম্বর সারি',
            'Run': 'চালান',
            'Running... {n} s': 'চলছে... {n} সেকেন্ড',
            'SQL statement': 'SQL স্টেটমেন্ট',
            'SQL': 'SQL',
            'Schema': 'স্কিমা',
            'Search objects': 'অবজেক্ট খুঁজুন',
            'Showing the first {n} bytes.': 'প্রথম {n} বাইট দেখানো হচ্ছে।',
            'Showing the first {n} objects. Type to search.': 'প্রথম {n} টি অবজেক্ট দেখানো হচ্ছে। খুঁজতে লিখুন।',
            'Showing the first {n} of {total} characters.': '{total} টির মধ্যে প্রথম {n} টি অক্ষর দেখানো হচ্ছে।',
            'Showing the first {n} of {total} columns. Use the SQL tab to see the rest.': '{total} টির মধ্যে প্রথম {n} টি কলাম দেখানো হচ্ছে। বাকিগুলো দেখতে SQL ট্যাব ব্যবহার করুন।',
            'Showing the first {n} of {total} columns.': '{total} টির মধ্যে প্রথম {n} টি কলাম দেখানো হচ্ছে।',
            'Showing the first {n} rows; the query has more.': 'প্রথম {n} টি সারি দেখানো হচ্ছে; কোয়েরিতে আরও আছে।',
            'Sort by {name}': '{name} অনুযায়ী সাজান',
            'Sorted by {name}, ascending': '{name} অনুযায়ী ঊর্ধ্বক্রমে সাজানো',
            'Sorted by {name}, descending': '{name} অনুযায়ী নিম্নক্রমে সাজানো',
            'Sorting cleared': 'সাজানো বাতিল হয়েছে',
            'Stopped after {n} seconds. The query took too long. Add a LIMIT, or choose a longer time limit.': '{n} সেকেন্ড পরে থামানো হয়েছে। কোয়েরি অনেক সময় নিয়েছে। LIMIT যোগ করুন, অথবা বেশি সময়সীমা বাছুন।',
            'Table rows': 'টেবিলের সারি',
            'Table': 'টেবিল',
            'Tables': 'টেবিলসমূহ',
            'The database engine stopped. Try again.': 'ডেটাবেস ইঞ্জিন থেমে গেছে। আবার চেষ্টা করুন।',
            'The database keeps no definition for this object (it was created automatically).': 'ডেটাবেসে এই অবজেক্টের কোনো সংজ্ঞা নেই (এটি স্বয়ংক্রিয়ভাবে তৈরি)।',
            'The file holds the first {n} rows.': 'ফাইলে প্রথম {n} টি সারি আছে।',
            'The image is larger than {size}, so it is not drawn.': 'ছবিটি {size}-এর চেয়ে বড়, তাই আঁকা হয়নি।',
            'This database has no tables.': 'এই ডেটাবেসে কোনো টেবিল নেই।',
            'This database is {size}. Databases above {limit} are not opened, because the whole file is held in memory.': 'এই ডেটাবেস {size}। {limit}-এর বড় ডেটাবেস খোলা হয় না, কারণ পুরো ফাইল মেমরিতে রাখা হয়।',
            'This file does not start with the SQLite header, so it is not a database.': 'ফাইলটি SQLite হেডার দিয়ে শুরু হয়নি, তাই এটি ডেটাবেস নয়।',
            'This page cannot run the database engine.': 'এই পাতায় ডেটাবেস ইঞ্জিন চালানো যাচ্ছে না।',
            'This table is empty.': 'এই টেবিল খালি।',
            'Time limit': 'সময়সীমা',
            'Unique': 'ইউনিক',
            'Unique.': 'ইউনিক।',
            'View': 'ভিউ',
            'Views of the database': 'ডেটাবেসের ভিউসমূহ',
            'Views': 'ভিউসমূহ',
            'Yes': 'হ্যাঁ',
            '{n} objects': '{n} টি অবজেক্ট',
            '{n} rows in {ms} ms': '{ms} মিলিসেকেন্ডে {n} টি সারি',
            '{n} seconds': '{n} সেকেন্ড',
            'PRAGMA {name} is not available. Only read-only pragmas such as table_info, index_list and foreign_key_list are.': 'PRAGMA {name} পাওয়া যায় না। শুধু table_info, index_list, foreign_key_list-এর মতো শুধু-পড়ার pragma চলে।',
            'This viewer is read-only. {word} is not allowed.': 'এই ভিউয়ার শুধু পড়ার জন্য। {word} চালানো যায় না।',
            'The statement is not text.': 'স্টেটমেন্টটি লেখা নয়।',
            'The statement is longer than 100,000 characters.': 'স্টেটমেন্ট ১,০০,০০০ অক্ষরের চেয়ে বড়।',
            'The comment is never closed.': 'মন্তব্য কখনো বন্ধ হয়নি।',
            'The quoted text is never closed.': 'উদ্ধৃত লেখা কখনো বন্ধ হয়নি।',
            'The bracketed name is never closed.': 'বন্ধনীর নাম কখনো বন্ধ হয়নি।',
            'Type a statement first.': 'আগে একটি স্টেটমেন্ট লিখুন।',
            'Only one statement can run at a time.': 'একবারে একটির বেশি স্টেটমেন্ট চলে না।',
            'Only SELECT, WITH, VALUES, EXPLAIN and read-only PRAGMA statements are allowed.': 'শুধু SELECT, WITH, VALUES, EXPLAIN এবং শুধু-পড়ার PRAGMA স্টেটমেন্ট চলে।',
            'EXPLAIN may only explain a SELECT, WITH or VALUES statement.': 'EXPLAIN শুধু SELECT, WITH বা VALUES স্টেটমেন্ট ব্যাখ্যা করতে পারে।',
            'A PRAGMA cannot be set here. Only reading is allowed.': 'এখানে PRAGMA বদলানো যায় না। শুধু পড়া চলে।',
            'Edit': 'সম্পাদনা', 'Preview': 'প্রিভিউ', 'Save': 'সংরক্ষণ', 'Save Document': 'নথি সংরক্ষণ করুন',
            'Download PDF': 'PDF ডাউনলোড', 'Download as PDF': 'PDF হিসেবে ডাউনলোড', 'Toggle Edit Mode': 'সম্পাদনা মোড বদলান',
            'Undo (Ctrl+Z)': 'পূর্বাবস্থায় ফেরান (Ctrl+Z)', 'Redo (Ctrl+Y)': 'আবার করুন (Ctrl+Y)',
            'Bold': 'গাঢ়', 'Bold (Ctrl+B)': 'গাঢ় (Ctrl+B)', 'Italic': 'তির্যক', 'Italic (Ctrl+I)': 'তির্যক (Ctrl+I)',
            'Underline (Ctrl+U)': 'আন্ডারলাইন (Ctrl+U)', 'Strikethrough': 'কাটা দাগ',
            'Text Color': 'লেখার রং', 'Fill Color': 'ভরাটের রং', 'Highlight Color': 'হাইলাইটের রং',
            'Font Family': 'ফন্ট', 'Font Size': 'ফন্টের আকার',
            'Align Left': 'বামে সাজান', 'Align Center': 'মাঝে সাজান', 'Align Right': 'ডানে সাজান', 'Justify': 'দুই পাশে সমান করুন',
            'Text Wrap': 'লেখা মোড়ানো', 'Merge Cells (Select a range first)': 'ঘর একত্র করুন (আগে পরিসর বাছুন)',
            'Insert Row Below': 'নিচে সারি যোগ করুন', 'Delete Selected Row': 'নির্বাচিত সারি মুছুন',
            'Insert Column Right': 'ডানে কলাম যোগ করুন', 'Delete Selected Column': 'নির্বাচিত কলাম মুছুন',
            'Search data in sheet...': 'শিটে খুঁজুন...', 'Enter text or formula...': 'লেখা বা সূত্র লিখুন...',
            'Active Cell': 'সক্রিয় ঘর', 'No selection': 'কিছু নির্বাচিত নয়',
            'Bullet List': 'বুলেট তালিকা', 'Numbered List': 'ক্রমিক তালিকা', 'Inline Code': 'ইনলাইন কোড',
            'Heading 1': 'শিরোনাম ১', 'Heading 2': 'শিরোনাম ২', 'Heading 3': 'শিরোনাম ৩',
            'Insert Blockquote': 'উদ্ধৃতি যোগ করুন', 'Insert Link': 'লিঙ্ক যোগ করুন', 'Insert Table': 'টেবিল যোগ করুন',
            'Small': 'ছোট', 'Normal': 'সাধারণ', 'Large': 'বড়', 'Huge': 'অনেক বড়',
            'Previous page': 'আগের পৃষ্ঠা', 'Next page': 'পরের পৃষ্ঠা', 'Page number': 'পৃষ্ঠা নম্বর',
            'Zoom In': 'বড় করুন', 'Zoom Out': 'ছোট করুন', 'Fit': 'ফিট', 'Fit to width': 'প্রস্থ অনুযায়ী ফিট করুন',
            'Search in document...': 'নথিতে খুঁজুন...', 'Search in document': 'নথিতে খুঁজুন',
            'Previous match': 'আগের মিল', 'Next match': 'পরের মিল', 'Show page thumbnails': 'পৃষ্ঠার থাম্বনেইল দেখান',
            'Hide page thumbnails': 'পৃষ্ঠার থাম্বনেইল লুকান', 'Page thumbnails': 'পৃষ্ঠার থাম্বনেইল',
            'PDF controls': 'PDF নিয়ন্ত্রণ', 'PDF pages': 'PDF পৃষ্ঠাসমূহ', 'PDF document': 'PDF নথি',
            'Reading the archive...': 'আর্কাইভ পড়া হচ্ছে...', 'Loading the archive reader...': 'আর্কাইভ রিডার লোড হচ্ছে...',
            'Reading the archive... {percent}%': 'আর্কাইভ পড়া হচ্ছে... {percent}%', 'Cancel': 'বাতিল', 'Back': 'পিছনে',
            'Archive path': 'আর্কাইভের পথ', 'Open as archive': 'আর্কাইভ হিসেবে খুলুন',
            'This archive is encrypted. Passwords are not supported in this version.': 'এই আর্কাইভ এনক্রিপ্ট করা। এই সংস্করণে পাসওয়ার্ড সমর্থিত নয়।',
            'This item is an archive. Open it here to browse its contents.': 'এই আইটেমটি একটি আর্কাইভ। বিষয়বস্তু দেখতে এখানেই খুলুন।',
            'This item is a symbolic link. It is shown but never followed.': 'এই আইটেমটি একটি সিমলিংক। এটি দেখানো হয়, কখনো অনুসরণ করা হয় না।',
            'This item is a special file and has no content to preview.': 'এই আইটেমটি বিশেষ ফাইল, প্রিভিউ করার মতো বিষয়বস্তু নেই।',
            'This name appears more than once in the archive. Only the first item can be opened.': 'এই নামটি আর্কাইভে একাধিকবার আছে। শুধু প্রথম আইটেমটি খোলা যায়।',
            'symlink': 'সিমলিংক', 'unsafe path': 'অনিরাপদ পথ', 'duplicate name': 'একই নাম',
            'Archive Contents': 'আর্কাইভের বিষয়বস্তু', 'Archive file preview': 'আর্কাইভের ফাইলের প্রিভিউ',
            'Select a file in the sidebar to preview its contents': 'বিষয়বস্তু দেখতে পাশের তালিকা থেকে একটি ফাইল বাছুন',
            'Failed to load file': 'ফাইল লোড করা যায়নি', 'Loading document...': 'নথি লোড হচ্ছে...',
            'Loading files into view...': 'ফাইল লোড হচ্ছে...', 'Image preview': 'ছবির প্রিভিউ',
            'Spreadsheet': 'স্প্রেডশিট', 'Spreadsheet toolbar': 'স্প্রেডশিট টুলবার', 'Document toolbar': 'নথির টুলবার',
            'Markdown toolbar': 'মার্কডাউন টুলবার', 'Sheets': 'শিটসমূহ', 'Selection summary': 'নির্বাচনের সারাংশ',
            'Sort descending': 'বিপরীত ক্রমে সাজান', 'Clear sort': 'সাজানো বাতিল করুন',
            'Filter this column': 'এই কলামে ফিল্টার করুন', 'Clear filters': 'ফিল্টার মুছুন',
            'Freeze header row': 'শিরোনাম সারি স্থির করুন', 'Unfreeze header row': 'শিরোনাম সারির স্থিরতা সরান',
            'Filter value': 'ফিল্টারের মান', 'Apply': 'প্রয়োগ করুন',
            'No matches': 'কোনো মিল নেই', 'Row numbers': 'সারি নম্বর', 'Spreadsheet grid': 'স্প্রেডশিট গ্রিড', 'Markdown editor': 'মার্কডাউন সম্পাদক', 'This file can\'t be shown here': 'এই ফাইল এখানে দেখানো যাচ্ছে না', 'There is no dedicated viewer for this kind of file, so here is a preview.': 'এই ধরনের ফাইলের জন্য আলাদা ভিউয়ার নেই, তাই প্রিভিউ দেখানো হচ্ছে।', 'This file could not be opened as {type}: {reason} Here is a preview instead.': 'এই ফাইল {type} হিসেবে খোলা যায়নি: {reason} তার বদলে প্রিভিউ দেখানো হচ্ছে।', 'Type': 'ধরন', 'Size': 'আকার', 'Text preview': 'টেক্সট প্রিভিউ', 'Hex preview': 'হেক্স প্রিভিউ', 'Show more': 'আরও দেখান', 'Open as Text': 'টেক্সট হিসেবে খুলুন', 'Open with another app': 'অন্য অ্যাপে খুলুন', 'Show in folder': 'ফোল্ডারে দেখান', 'Open this file another way': 'এই ফাইল অন্যভাবে খুলুন', 'File preview': 'ফাইলের প্রিভিউ', 'This document has no text.': 'এই নথিতে কোনো লেখা নেই।', 'Image': 'ছবি', '(no subject)': '(বিষয় নেই)', 'Attachments': 'সংযুক্তি', 'From': 'প্রেরক', 'To': 'প্রাপক', 'Cc': 'কপি', 'Date': 'তারিখ', 'Slide {n}': 'স্লাইড {n}', 'Showing the text only: the full layout could not be drawn.': 'শুধু লেখা দেখানো হচ্ছে: পুরো বিন্যাস আঁকা যায়নি।', 'Document': 'নথি', 'Show outline': 'সূচিপত্র দেখান', 'Hide outline': 'সূচিপত্র লুকান', 'Outline': 'সূচিপত্র', 'Untitled': 'শিরোনামহীন', 'Rotate page': 'পৃষ্ঠা ঘোরান', 'Fit to window': 'উইন্ডোতে ফিট করুন', 'Actual size': 'আসল আকার', 'Show photo details': 'ছবির বিবরণ দেখান', 'Photo details': 'ছবির বিবরণ', 'Image controls': 'ছবির নিয়ন্ত্রণ', 'Details': 'বিবরণ', 'Format': 'ফরম্যাট', 'Dimensions': 'মাপ', 'Camera': 'ক্যামেরা', 'Lens': 'লেন্স', 'Taken': 'তোলার সময়', 'Exposure': 'এক্সপোজার', 'Aperture': 'অ্যাপারচার', 'ISO': 'ISO', 'Focal length': 'ফোকাল দৈর্ঘ্য', 'Size in file': 'ফাইলের মাপ', 'Software': 'সফটওয়্যার', 'No photo details in this file': 'এই ফাইলে ছবির বিবরণ নেই', 'Match theme colours': 'থিমের রঙের সাথে মেলান', 'Original colours': 'আসল রং', 'Theme': 'থিম', 'Showing {shown} of {total} rows': '{total} সারির মধ্যে {shown} টি দেখানো হচ্ছে', 'Show more rows': 'আরও সারি দেখান', 'Sort ascending': 'ক্রমানুসারে সাজান', 'Page {n} of {total}': 'পৃষ্ঠা {n} / {total}', 'Page {n}': 'পৃষ্ঠা {n}',
            'Match {i} of {n}': '{n} টির মধ্যে {i} নম্বর মিল', '{count} matches': '{count} টি মিল',
            'Count: {n}': 'গণনা: {n}', 'Sum: {n}': 'যোগফল: {n}', 'Avg: {n}': 'গড়: {n}',
            'Failed to render Markdown': 'মার্কডাউন দেখানো যায়নি',
            'Slides': 'স্লাইডসমূহ', 'Slide {n} of {total}': '{total} টির মধ্যে স্লাইড {n}', 'Speaker notes': 'বক্তার নোট',
            'Unsupported content: {name}': 'অসমর্থিত বিষয়বস্তু: {name}', 'Slide {n} could not be displayed': 'স্লাইড {n} দেখানো যায়নি',
            'Picture': 'ছবি',
            'Table of contents': 'সূচিপত্র', 'Front matter': 'ফ্রন্ট ম্যাটার', 'Image not shown': 'ছবি দেখানো হয়নি',
            'Opens in your browser': 'ব্রাউজারে খুলবে', 'Diagram': 'ডায়াগ্রাম', 'Diagram could not be drawn': 'ডায়াগ্রাম আঁকা যায়নি',
            'Markdown document': 'মার্কডাউন নথি', 'Export': 'এক্সপোর্ট', 'Present as slides': 'স্লাইড হিসেবে দেখান', 'Export progress': 'এক্সপোর্টের অগ্রগতি',
            'HTML page (.html)': 'HTML পাতা (.html)', 'PDF document (.pdf)': 'PDF নথি (.pdf)', 'Word document (.docx)': 'Word নথি (.docx)',
            'Choose where to save {name}': '{name} কোথায় সংরক্ষণ করবেন তা বাছুন', 'Building the HTML page...': 'HTML পাতা তৈরি হচ্ছে...',
            'Building the Word document...': 'Word নথি তৈরি হচ্ছে...', 'Reading the document...': 'নথি পড়া হচ্ছে...',
            'Preparing the PDF...': 'PDF প্রস্তুত হচ্ছে...', 'Drawing the PDF pages...': 'PDF-এর পৃষ্ঠা আঁকা হচ্ছে...',
            'An export is already running.': 'একটি এক্সপোর্ট ইতিমধ্যে চলছে।',
            'This document is too large to export. Split it and try again.': 'নথিটি এক্সপোর্টের জন্য অনেক বড়। ভাগ করে আবার চেষ্টা করুন।',
            'This document is too long for PDF export. Export it as HTML or Word instead.': 'নথিটি PDF এক্সপোর্টের জন্য অনেক লম্বা। বদলে HTML বা Word হিসেবে এক্সপোর্ট করুন।',
            'The images in this document are too large to export.': 'নথির ছবিগুলো এক্সপোর্টের জন্য অনেক বড়।',
            'Export failed.': 'এক্সপোর্ট ব্যর্থ হয়েছে।', 'Saved {name}': '{name} সংরক্ষিত হয়েছে', 'Export cancelled.': 'এক্সপোর্ট বাতিল হয়েছে।',
            'Slides need the rich Markdown renderer.': 'স্লাইডের জন্য সম্পূর্ণ মার্কডাউন রেন্ডারার দরকার।',
            'There is nothing to show as slides.': 'স্লাইড হিসেবে দেখানোর মতো কিছু নেই।',
            'Slide show': 'স্লাইড শো', 'slide': 'স্লাইড', 'Previous slide': 'আগের স্লাইড', 'Next slide': 'পরের স্লাইড',
            'Full screen (F)': 'পূর্ণ পর্দা (F)', 'Close slide show (Escape)': 'স্লাইড শো বন্ধ করুন (Escape)', 'Slide progress': 'স্লাইডের অগ্রগতি',
            'Only the first {n} slides are shown.': 'শুধু প্রথম {n}টি স্লাইড দেখানো হয়েছে।',
            'PlantUML diagrams are not drawn: PlantUML needs Java or a server, and this viewer never uses the network.': 'PlantUML ডায়াগ্রাম আঁকা হয় না: PlantUML-এর জন্য Java বা সার্ভার লাগে, আর এই ভিউয়ার কখনো নেটওয়ার্ক ব্যবহার করে না।',
            'Annotate': 'টীকা', 'Highlight text': 'টেক্সট হাইলাইট করুন', 'Add text': 'লেখা যোগ করুন', 'Draw': 'আঁকুন', 'Add image': 'ছবি যোগ করুন',
            'Delete selected annotation': 'নির্বাচিত টীকা মুছুন', 'Undo annotation': 'টীকা পূর্বাবস্থায় ফেরান', 'Redo annotation': 'টীকা আবার করুন',
            'Highlight colour': 'হাইলাইটের রং', 'Highlight colour: {name}': 'হাইলাইটের রং: {name}',
            'Yellow': 'হলুদ', 'Green': 'সবুজ', 'Blue': 'নীল', 'Pink': 'গোলাপি', 'Red': 'লাল',
            'Highlight mode on. Select text to highlight it.': 'হাইলাইট মোড চালু। হাইলাইট করতে লেখা বাছুন।',
            'Text mode on. Click the page, or press Enter on it, to add a text box.': 'লেখা মোড চালু। টেক্সট বক্স যোগ করতে পৃষ্ঠায় ক্লিক করুন বা পৃষ্ঠায় Enter চাপুন।',
            'Drawing mode on. Drag on the page to draw.': 'আঁকার মোড চালু। আঁকতে পৃষ্ঠায় টানুন।',
            'Image mode on.': 'ছবি মোড চালু।', 'Annotation mode off.': 'টীকা মোড বন্ধ।', 'Annotation deleted.': 'টীকা মুছে ফেলা হয়েছে।',
            'Type here': 'এখানে লিখুন', 'Choose a PNG, JPEG, WebP or GIF image.': 'PNG, JPEG, WebP বা GIF ছবি বাছুন।',
            'That image is larger than {mb} MB.': 'ছবিটি {mb} MB এর চেয়ে বড়।', 'That image file is empty.': 'ছবির ফাইলটি খালি।',
            'Scroll to a page first.': 'আগে একটি পৃষ্ঠায় যান।',
            'Image added. Drag it into place, then press Delete to remove it.': 'ছবি যোগ হয়েছে। জায়গায় টেনে বসান; সরাতে Delete চাপুন।',
            'The image could not be added.': 'ছবিটি যোগ করা যায়নি।',
            'Editing is off: this PDF is larger than {mb} MB.': 'সম্পাদনা বন্ধ: এই PDF {mb} MB এর চেয়ে বড়।',
            'Editing is off for this PDF because it is streamed from disk.': 'এই PDF ডিস্ক থেকে স্ট্রিম হওয়ায় সম্পাদনা বন্ধ।',
            'Editing is off for this PDF, so there is nothing to save.': 'এই PDF-এ সম্পাদনা বন্ধ, তাই সংরক্ষণ করার কিছু নেই।',
            'The saved PDF did not keep the original file intact, so nothing was written.': 'সংরক্ষিত PDF মূল ফাইলকে অক্ষত রাখেনি, তাই কিছু লেখা হয়নি।',
            'Remove text box': 'টেক্সট বক্স সরান', 'Remove highlight': 'হাইলাইট সরান', 'Remove drawing': 'আঁকা সরান', 'Remove image': 'ছবি সরান',
            'Change colour': 'রং বদলান', 'Colour choices': 'রঙের পছন্দ', 'Text colour': 'লেখার রং', 'Drawing colour': 'আঁকার রং',
            'Resize from the top left corner': 'উপরের বাম কোণ থেকে মাপ বদলান', 'Resize from the top edge': 'উপরের প্রান্ত থেকে মাপ বদলান',
            'Resize from the top right corner': 'উপরের ডান কোণ থেকে মাপ বদলান', 'Resize from the right edge': 'ডান প্রান্ত থেকে মাপ বদলান',
            'Resize from the bottom right corner': 'নিচের ডান কোণ থেকে মাপ বদলান', 'Resize from the bottom edge': 'নিচের প্রান্ত থেকে মাপ বদলান',
            'Resize from the bottom left corner': 'নিচের বাম কোণ থেকে মাপ বদলান', 'Resize from the left edge': 'বাম প্রান্ত থেকে মাপ বদলান',
            'Highlight': 'হাইলাইট', 'Drawing': 'আঁকা', 'Text box': 'টেক্সট বক্স',
            'Highlight added': 'হাইলাইট যোগ হয়েছে', 'Text box added': 'টেক্সট বক্স যোগ হয়েছে', 'Drawing added': 'আঁকা যোগ হয়েছে', 'Image added': 'ছবি যোগ হয়েছে',
        },
    };

    let language = 'en';

    function pick(tag) {
        const base = String(tag || 'en').toLowerCase().split(/[-_]/)[0];
        return DICTIONARY[base] ? base : 'en';
    }

    function setLanguage(tag) {
        language = pick(tag);
        return language;
    }

    function t(key, vars) {
        const table = DICTIONARY[language];
        let text = (table && table[key]) || key;
        if (vars) text = text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
        return text;
    }

    /** Translates leaf text, title, placeholder and aria-label attributes under `rootEl`. */
    function translateDom(rootEl) {
        if (language === 'en') return;
        const walker = rootEl.ownerDocument.createTreeWalker(rootEl, 1 /* SHOW_ELEMENT */);
        let node = walker.currentNode;
        while (node) {
            const el = node;
            for (const attr of ['title', 'placeholder', 'aria-label']) {
                const value = el.getAttribute(attr);
                if (value && DICTIONARY[language][value]) el.setAttribute(attr, DICTIONARY[language][value]);
            }
            if (el.children.length === 0) {
                const text = (el.textContent || '').trim();
                if (text && DICTIONARY[language][text]) el.textContent = DICTIONARY[language][text];
            }
            node = walker.nextNode();
        }
    }

    return { setLanguage, t, translateDom, pick, languages: ['en', ...Object.keys(DICTIONARY)], DICTIONARY };
});
