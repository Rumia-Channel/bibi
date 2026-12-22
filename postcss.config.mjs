// Bibi-authored UI stylesheets are written in rem at render time so a phone in desktop-site mode
// can scale the whole interface with the root font size (Dantalian's --phone-font-size approach).
// Sass still authors in px; this final pass turns positive px lengths into equivalent rem (16px = 1rem).
// Book-content CSS (bibi.book.scss) is excluded: each EPUB document has its own root font size.
const pxToRem = {
    postcssPlugin: 'bibi-px-to-rem',
    Declaration(Decl) {
        const File = (Decl.source?.input?.file || '').replaceAll('\\', '/');
        if(!File.includes('/__src/bibi/') || File.includes('/bibi-demo/') || File.endsWith('/bibi.book.scss')) return;
        const Value = Decl.value;
        if(!Value || !/px/i.test(Value) || /url\s*\(/i.test(Value) && Value.trim().toLowerCase().startsWith('url(')) return; // data-URI-only values have no lengths
        let Out = '', I = 0;
        while(I < Value.length) {
            const Ch = Value[I], Rest = Value.slice(I);
            if(Ch === '"' || Ch === "'") { // keep quoted strings verbatim
                let J = I + 1; while(J < Value.length && Value[J] !== Ch) J += Value[J] === '\\' ? 2 : 1;
                Out += Value.slice(I, Math.min(J + 1, Value.length)); I = J + 1; continue;
            }
            if(/^url\s*\(/i.test(Rest)) { // keep url(...) payloads (inline SVG/data fonts) verbatim
                let J = I, Depth = 0;
                do { if(Value[J] === '(') Depth++; else if(Value[J] === ')') Depth--; J++; } while(J < Value.length && Depth > 0);
                Out += Value.slice(I, J); I = J; continue;
            }
            const Prev = I > 0 ? Value[I - 1] : '';
            if(!/[A-Za-z0-9_.-]/.test(Prev)) {
                const Match = /^-?(?:\d*\.)?\d+px(?![A-Za-z0-9_-])/i.exec(Rest);
                if(Match) {
                    const Px = parseFloat(Match[0]);
                    Out += Px === 0 ? Match[0] : `${ +(Px / 16).toFixed(6) }rem`; // keep 0px: valid inside max()/calc() with lengths
                    I += Match[0].length; continue;
                }
            }
            Out += Ch; I++;
        }
        Decl.value = Out;
    },
};

export default {
    parser: false,
    plugins: [
        'postcss-preset-env',
        'cssnano',
        pxToRem,
    ]
};
