#!/bin/sh
# Fit every generated wig and beard to the unified bodies (after a body rebuild, or a new piece).
#   blender/fit_hair_pieces.sh
# The pieces are head-frame models from fit_hair.py: game/public/assets/models/hair/hair_<style>.glb
# and beard_<style>.glb. One Blender at a time: see blender/UNIFIED_GROOM.md, "Generated wigs".
cd "$(dirname "$0")/.." || exit 1
H=game/public/assets/models/hair
CURLY="--up -0.10 --forward -0.02"
fit() {  # gender style piece [options]
  g=$1; style=$2; piece=$3; shift 3
  nice blender -b -t 4 --factory-startup -P blender/unified_hair_piece.py -- \
    --piece "$H/$piece.glb" --style "$style" \
    --body "game/public/assets/models/units/human_${g}_base.glb" --gender "$g" --out "$H" "$@" 2>&1 |
    grep -E "HAIR_PIECE|Error|Traceback" -A6 | cut -c1-240
}
# women: two short, two mid-length, one long
for style in pixie bob wavy long; do fit f $style hair_$style; done
fit f curly hair_curly $CURLY     # this piece was registered high and forward on its own head
# men: two short, two mid-length, one long (tied back)
for style in short crop swept tail; do fit m $style hair_$style; done
fit m curly hair_curly $CURLY
for style in short full moustache goatee; do fit m beard_$style beard_$style --kind beard --clear .0012; done
