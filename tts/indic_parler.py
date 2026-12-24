# Indic Parler-TTS (AI4Bharat, Apache-2.0) as a program DrishyaForge talks to: one JSON request per line on
# standard input, one JSON answer per line on standard output. You install Python, the packages and the model;
# see docs/VOICE.md. It works offline: nothing is downloaded here.
#   python indic_parler.py <model folder> [<description tokenizer folder or name>]
import json
import os
import sys

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")


def main():
    answers = sys.stdout
    sys.stdout = sys.stderr  # libraries print; only answers may reach the caller
    model_dir = sys.argv[1]
    try:
        import soundfile
        import torch
        from parler_tts import ParlerTTSForConditionalGeneration
        from transformers import AutoTokenizer

        device = "cuda" if torch.cuda.is_available() else "cpu"
        model = ParlerTTSForConditionalGeneration.from_pretrained(model_dir, local_files_only=True).to(device)
        words = AutoTokenizer.from_pretrained(model_dir, local_files_only=True)
        described = sys.argv[2] if len(sys.argv) > 2 else model.config.text_encoder._name_or_path
        styles = AutoTokenizer.from_pretrained(described, local_files_only=True)
        failure = None
    except Exception as error:  # reported per request, so the caller sees why
        failure = f"{type(error).__name__}: {error}"

    for line in sys.stdin:
        try:
            if failure:
                raise RuntimeError(failure)
            request = json.loads(line)
            torch.manual_seed(int(request.get("seed", 0)))
            style = styles(request["description"], return_tensors="pt").to(device)
            text = words(request["text"], return_tensors="pt").to(device)
            audio = model.generate(
                input_ids=style.input_ids, attention_mask=style.attention_mask,
                prompt_input_ids=text.input_ids, prompt_attention_mask=text.attention_mask,
            )
            soundfile.write(request["out"], audio.cpu().numpy().squeeze(), model.config.sampling_rate, subtype="PCM_16")
            answer = {"ok": True}
        except Exception as error:
            answer = {"ok": False, "error": f"{type(error).__name__}: {error}"[:500]}
        print(json.dumps(answer), file=answers, flush=True)


if __name__ == "__main__":
    main()
