#!/bin/zsh
# usage: gen.sh NN "scene"
n=$1; scene=$2; mkdir -p raw/s$n
ask-gemini -I -e medium -t 600 -C raw/s$n "Create one image. Landscape 16:10 (wide, e.g. 1600x1000). Scene: $scene. Style: rich, detailed digital painting with a neon / synthwave palette (teal, mint, magenta, amber, violet) on deep navy darks, cinematic lighting, high contrast, fills the whole frame edge to edge with interesting detail everywhere (it will be revealed piece by piece in a puzzle game, so every region should be pleasant to see). No text, no letters, no logos, no UI, no borders, no watermarks." > raw/s$n/answer.txt 2> raw/s$n/log.txt
echo "s$n done: $(ls raw/s$n | grep -iE 'jpe?g|png|webp' | head -1)"
