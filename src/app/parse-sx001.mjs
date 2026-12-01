import fs from 'node:fs';
import path from 'node:path';

const INPUT_TXT = process.argv[2] || './sx001g_issue_20.txt';
const OUTPUT_JSON = process.argv[3] || './src/assets/sx001g-glossary.json';

const NOISE_PATTERNS = [
    /^SX001G-B6865-0X000-00$/i,
    /^SX001G-A-\d{2}-/i,
    /^Applicable to:/i,
    /^Chap\s+\d+(\.\d+)?$/i,
    /^Chapter\s+\d+(\.\d+)?$/i,
    /^Glossary\s*-\s*[A-Z]$/i,
    /^DMC-SX001G-/i,
    /^\d{4}-\d{2}-\d{2}\s+Page\s+\d+$/i,
    /^End of data module$/i,
    /^Chap No\.\/Document No\.\s+Title$/i,
    /^Table\s+\d+\s+References$/i
];

const ENTRY_HEADER_RX = /^(\d+)\s+([A-Za-z][A-Za-z0-9 ]*)$/;
const SECTION_RX = /^(Definition|Note(?:\s+\d+)?|References?|Examples?|Valid values|Type|Source of [Dd]efinition)$/;
const BULLET_RX = /^[−•\-–\*]\s+/;

function loadAndCleanLines(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw
        .replace(/\r\n/g, '\n')
        .replace(/\f/g, '\n')
        .replace(/\u00a0/g, ' ')
        .split('\n')
        .map(line => line.replace(/\s+/g, ' ').trim())
        .filter(line => line.length > 0)
        .filter(line => !NOISE_PATTERNS.some(rx => rx.test(line)));
}

function appendItem(targetArray, line) {
    if (BULLET_RX.test(line) || targetArray.length === 0) {
        targetArray.push(line.replace(BULLET_RX, '').trim());
    } else {
        targetArray[targetArray.length - 1] += ` ${line}`;
    }
}

function buildDictionary(lines) {
    const dictionary = {};
    let current = null;
    let section = null;
    let started = false;

    const saveCurrent = () => {
        if (!current || current.term === 'No glossary entries') return;

        const entry = {
            term: current.term,
            definition: current.definition.join(' ').replace(/\s+/g, ' ').trim(),
            type: current.type.join(' ').replace(/\s+/g, ' ').trim() || null,
            notes: current.notes.map(n => n.join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean),
            examples: current.examples,
            validValues: current.validValues,
            references: current.references,
            source: current.source.join(' ').trim() || null
        };

        if (!dictionary[entry.term]) {
            dictionary[entry.term] = entry;
        } else {
            // Gère les doublons (ex: "assembly" présent en Business Term et en UML string)
            if (!dictionary[entry.term].variants) {
                dictionary[entry.term].variants = [{ ...dictionary[entry.term] }];
            }
            dictionary[entry.term].variants.push(entry);

            if (dictionary[entry.term].type === 'Business Term' && entry.type !== 'Business Term') {
                const variants = dictionary[entry.term].variants;
                dictionary[entry.term] = { ...entry, variants };
            }
        }
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // On ignore les pages d'intro / sommaire général jusqu'à la première définition du Chapitre 2.1
        if (!started) {
            if (ENTRY_HEADER_RX.test(line) && lines[i + 1] === 'Definition') {
                started = true;
            } else {
                continue;
            }
        }

        // Une vraie entrée du glossaire est toujours "<num> <Nom>" suivi de "Definition"
        const matchEntry = line.match(ENTRY_HEADER_RX);
        if (matchEntry && lines[i + 1] === 'Definition') {
            saveCurrent();
            current = {
                term: matchEntry[2].trim(),
                definition: [],
                type: [],
                notes: [],
                examples: [],
                validValues: [],
                references: [],
                source: []
            };
            section = null;
            continue;
        }

        if (!current) continue;

        const matchSection = line.match(SECTION_RX);
        if (matchSection) {
            const name = matchSection[1];
            if (name.startsWith('Note')) {
                section = 'Note';
                current.notes.push([]);
            } else if (name.startsWith('Reference')) {
                section = 'References';
            } else if (name.startsWith('Example')) {
                section = 'Examples';
            } else if (name.startsWith('Source')) {
                section = 'Source';
            } else {
                section = name;
            }
            continue;
        }

        switch (section) {
            case 'Definition':
                current.definition.push(line);
                break;
            case 'Type':
                current.type.push(line.replace(BULLET_RX, '').trim());
                break;
            case 'Note':
                current.notes[current.notes.length - 1].push(line.replace(BULLET_RX, '').trim());
                break;
            case 'Examples':
                appendItem(current.examples, line);
                break;
            case 'Valid values':
                if (!/^Proposed values:?$/i.test(line) && !/^Valid classes/i.test(line)) {
                    appendItem(current.validValues, line);
                }
                break;
            case 'References':
                appendItem(current.references, line);
                break;
            case 'Source':
                current.source.push(line.replace(BULLET_RX, '').trim());
                break;
        }
    }

    saveCurrent();
    return dictionary;
}

const lines = loadAndCleanLines(INPUT_TXT);
const dict = buildDictionary(lines);

fs.mkdirSync(path.dirname(OUTPUT_JSON), { recursive: true });
fs.writeFileSync(OUTPUT_JSON, JSON.stringify(dict, null, 2), 'utf8');

console.log(`Terminé : ${Object.keys(dict).length} définitions extraites dans ${OUTPUT_JSON}`);