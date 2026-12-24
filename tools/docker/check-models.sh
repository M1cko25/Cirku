#!/bin/sh
# Stops the image build when the 3D models are still Git LFS pointers: parts would not show.
if head -c 60 packages/parts/src/prototyping/breadboard_830/model.glb | grep -q git-lfs; then
  echo 'The 3D models are missing. Run "git lfs install" and "git lfs pull" in the repo, then build again.' >&2
  exit 1
fi
