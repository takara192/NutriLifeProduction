# Pose model and sample attribution

MediaPipe Pose Landmarker, Google AI Edge / MediaPipe authors.
Model assets are unchanged FP16 v1 bundles from Google's official model storage.
See `motion-models.json` for exact URLs, sizes and SHA-256 digests.

- Official documentation: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
- Lite model card linked by the documentation (Apache-2.0; same SHA): https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite
- Full model card linked by the documentation (Apache-2.0): https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Full
- License text: `APACHE-2.0-mediapipe.txt` in this assets folder.

The unchanged `sample_pose.jpg` is included in androidTest assets only, from
https://github.com/google-ai-edge/mediapipe-samples/blob/main/examples/pose_landmarker/android/app/src/main/assets/sample_pose.jpg
under the sample repository's Apache-2.0 license:
https://github.com/google-ai-edge/mediapipe-samples/blob/main/LICENSE
Copyright 2022 The TensorFlow Authors. All rights reserved.

The application counter and provisional feedback rules are separate project code;
the pretrained pose model is not a model trained by this project and its output
does not by itself certify correct exercise technique.
