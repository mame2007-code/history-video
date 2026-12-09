"""ナレーション音声を作る（Microsoft Edge の読み上げ音声 / edge-tts, ja-JP-NanamiNeural）

使い方:  node tools/dump.js  →  python tools/build_audio.py  →  python build.py
tools/lines.json の各セリフを audio/{key}.mp3 に保存する。すでにあるファイルは作り直さない。
"""
import asyncio, json, os, sys

import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio')
VOICE = 'ja-JP-NanamiNeural'
os.makedirs(OUT, exist_ok=True)

lines = json.load(open(os.path.join(ROOT, 'tools', 'lines.json'), encoding='utf-8'))
todo = [(k, t) for k, t in lines.items() if not os.path.exists(os.path.join(OUT, k + '.mp3'))]
print(f'{len(lines)} lines, {len(todo)} to make', flush=True)
sem = asyncio.Semaphore(8)
done = 0
failed = []


async def make(key, text):
    global done
    async with sem:
        for attempt in range(5):
            try:
                audio = bytearray()
                async for ch in edge_tts.Communicate(text, VOICE, rate='+5%').stream():
                    if ch['type'] == 'audio':
                        audio += ch['data']
                if not audio:
                    raise RuntimeError('empty audio')
                tmp = os.path.join(OUT, key + '.tmp')
                open(tmp, 'wb').write(audio)
                os.replace(tmp, os.path.join(OUT, key + '.mp3'))
                break
            except Exception as e:  # noqa
                if attempt == 4:
                    failed.append(key)
                    print('  FAILED', text[:30], e, file=sys.stderr, flush=True)
                    return
                await asyncio.sleep(2 + attempt * 4)
    done += 1
    if done % 200 == 0:
        print(f'  {done}/{len(todo)}', flush=True)


async def main():
    await asyncio.gather(*(make(k, t) for k, t in todo))
    print(f'done {done}, failed {len(failed)}', flush=True)

asyncio.run(main())
