#!/bin/sh
# 音の素材を、ゲームで使う形に切り出して小さくするスクリプト（ffmpeg を使う）
#
# 素材：BigSoundBank（https://bigsoundbank.com）の音。すべて CC0（パブリックドメイン）
#   0981 Cat purring #2 / 0098 Small mewing of a cat / 0494 Little meow of a cat
#   1890 Meow cat #2 / 1901 Meow cat #13 / 1902 Meow cat #14
#   1859 Evening birds / 1667 Robin #1 / 1020 Field cricket
# ダウンロードした .ogg を assets-src/sounds に置いてから、games/neko-iyashi で実行する：
#   sh tools/prep-sounds.sh
#
# 出力：public/sounds/*.mp3（どのブラウザでも再生できるよう MP3、モノラル）

set -e
SRC=assets-src/sounds
OUT=public/sounds
mkdir -p "$OUT"

# 長い音（くり返し流す）：start 秒から dur 秒を切り出す。音量はそろえる
loopclip() { # 名前 素材 start dur ビットレート
  ffmpeg -y -v error -ss "$3" -t "$4" -i "$SRC/$2.ogg" -ac 1 -ar 44100 \
    -af "loudnorm=I=-20:TP=-2" -b:a "$5" "$OUT/$1.mp3"
}

# 短い音（鳴き声1声ぶん）：前後をなめらかに消して、大きさをそろえる
shot() { # 名前 素材 start end
  d=$(awk "BEGIN{print $4 - $3}")
  fo=$(awk "BEGIN{print $d - 0.04}")
  ffmpeg -y -v error -ss "$3" -t "$d" -i "$SRC/$2.ogg" -ac 1 -ar 44100 \
    -af "afade=t=in:d=0.01,afade=t=out:st=$fo:d=0.04,loudnorm=I=-16:TP=-1.5" -b:a 64k "$OUT/$1.mp3"
}

# ゴロゴロ（いちばん安定している区間）
loopclip purr 0981 55 30 64k
# 昼の庭の鳥・夜の虫
loopclip birds 1859 40 70 48k
loopclip crickets 1020 0 36 48k
# ときどき近くで鳴くコマドリ
shot robin 1667 0 2.27

# 鳴き声：短く小さい「にゃ」（あいさつ・返事）
shot mew1 0098 0.00 0.70
shot mew2 0098 1.06 1.77
shot mew3 0098 2.15 2.65
shot mew4 0098 3.20 3.86
shot mew5 0494 0.00 0.55
# 鳴き声：はっきりした「にゃーん」（呼ぶ・ねだる）
shot meow1 1890 0.00 2.05
shot meow2 1901 0.68 2.04
shot meow3 1901 3.86 5.49
shot meow4 1901 6.58 8.33
shot meow5 1902 0.00 1.50
shot meow6 1902 2.88 4.27
shot meow7 1902 5.07 5.80
shot meow8 1902 6.81 7.36

ls -la "$OUT"
