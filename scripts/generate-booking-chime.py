import math, struct, wave
from pathlib import Path
target=Path(__file__).resolve().parents[1]/'android/app/src/main/res/raw/ae_booking_alert.wav'
target.parent.mkdir(parents=True,exist_ok=True)
rate=22050
notes=[659.25,880,1046.5,0,659.25,880,1046.5]
samples=[]
for freq in notes:
    duration=.22 if freq else .16
    for i in range(int(rate*duration)):
        t=i/rate
        envelope=min(1,t/.015)*max(0,1-t/duration)**1.4
        value=.4*envelope*(math.sin(2*math.pi*freq*t)+.15*math.sin(4*math.pi*freq*t)) if freq else 0
        samples.append(struct.pack('<h',int(32767*value)))
with wave.open(str(target),'wb') as f:
    f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(b''.join(samples))
print('Created booking notification chime')
