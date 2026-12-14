import json
import sys
from pathlib import Path

import ctranslate2
import sentencepiece


directory = Path(__file__).parent / ".cache" / "nllb"
tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(directory / "sentencepiece.bpe.model"))
model = ctranslate2.Translator(str(directory), device="cpu", compute_type="int8", intra_threads=2)


def translate(target, titles):
    output = [None] * len(titles)
    indices = []
    inputs = []
    for index, title in enumerate(titles):
        tokens = ["eng_Latn", *tokenizer.encode_as_pieces(title), "</s>"]
        if len(tokens) <= 512:
            indices.append(index)
            inputs.append(tokens)
    if not inputs:
        return output

    results = model.translate_batch(
        inputs, target_prefix=[[target]] * len(inputs), beam_size=1,
        max_decoding_length=256, return_end_token=True,
    )
    for index, result in zip(indices, results, strict=True):
        tokens = result.hypotheses[0]
        # Never present a truncated prediction as a complete headline.
        if tokens and tokens[0] == target and tokens[-1] == "</s>":
            output[index] = tokenizer.decode(tokens[1:-1]).strip()
    return output


for line in sys.stdin.buffer:
    request = json.loads(line)
    print(json.dumps(translate(request["target"], request["titles"])), flush=True)
