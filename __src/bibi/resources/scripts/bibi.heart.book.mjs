// Heart of Bibi — Book (split from bibi.heart.js; peers via shared context, no cycles)
//==============================================================================================================================================
//----------------------------------------------------------------------------------------------------------------------------------------------

//-- Book

//----------------------------------------------------------------------------------------------------------------------------------------------


export const B = { // Bibi.Book
    Path: '',
    PathDelimiter: ' > ',
    DataElement: null,
    Container: { Source: { Path: 'META-INF/container.xml' } },
    Package: { Source: {}, Metadata: {}, Manifest: {}, Spine: [] },
    Nav: {}, CoverImage: {},
    FileDigit: 0,
    Archive: null, // The extraction archive (JSZip) kept for lazy re-extraction while ExtractionPolicy is 'at-once'.
    BlobURLs: new Set() // Every object URL created through O.createBlobURL, so that they can be revoked together.
};




