# Run in the folder of the voice: reads a list of texts and writes one wav for each.
import sys,json,soundfile as sf
from kokoro_onnx import Kokoro
k=Kokoro('kokoro.onnx','voices.bin')
for j in json.load(open(sys.argv[1])):
    a,r=k.create(j['text'],voice=j['voice'],speed=j.get('speed',1.0),lang='en-gb' if j['voice'][0]=='b' else 'en-us');sf.write(j['out'],a,r)
