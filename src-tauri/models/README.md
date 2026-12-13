# The language model of the note search

`model.onnx` and `tokenizer.json` are not in the repository (the model is 279 MB). `npm run model:fetch` gets them and checks their sums; the builds run it by themselves.

- Model: [multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base) by intfloat, compressed to 8 bits by its authors.
- Licence: MIT.
- Used by `src-tauri/src/semantic.rs`, on this computer only.

Why this one: on `src-tauri/tests-data/search-quality.json` (40 questions that share no words with the notes) it puts the right note first 25 times, the small model of the family 19 times; a question takes about 40 ms. The test in `semantic.rs` guards that.
