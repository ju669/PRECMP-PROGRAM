# Stillframe Studio

영상의 짧은 구간을 불러와 배경 추적, 인물 분리, 3D 소품 배치, 라이팅, 애니메이션과 합성을 작업하는 브라우저 앱입니다. 이 폴더만으로 실행되며 저장소 루트의 BB Studio와는 별개입니다.

## 실행

1. [저장소 ZIP 다운로드](https://github.com/ju669/PRECMP-PROGRAM/archive/refs/heads/main.zip) 후 압축을 풉니다.
2. `Stillframe/index.html`을 WebGL 2와 하드웨어 가속을 지원하는 Chrome에서 엽니다. `vendor` 폴더와 JS, CSS 파일을 함께 두세요.
3. **새 프로젝트**에서 브라우저로 재생할 수 있는 동영상이나 이미지 시퀀스를 선택합니다. 구간과 FPS를 확인하고 **컷 만들고 추적하기**를 누릅니다.

서버나 계정, 별도 패키지 설치가 필요하지 않습니다. 영상 처리와 AI 인물 분리는 브라우저 안에서 수행됩니다. 별도 HTML 한 파일로 묶으려면 Python 3 환경에서 아래 명령을 실행하세요.

```sh
cd Stillframe
python3 bundle.py
```

## 작업 방법

- **매치무브**에서 2D 추적점, 격자, 이동 그래프를 확인하세요. 배경이 미끄러지면 고정된 영역을 지정해 다시 추적하거나 보정 키를 추가할 수 있습니다.
- **3D 공간 고정**은 해당 컷과 같은 프레임 수의 Stillframe 카메라 JSON이 필요합니다. 매치무브에서 카메라를 불러온 뒤 소품마다 기준 거리와 바닥에서 띄울 높이를 지정하세요. 새 영상의 자동 추적은 2D입니다. 카메라 데이터나 프로젝트 샘플은 포함하지 않습니다.
- **모델링**에서 GLB, glTF, OBJ, FBX, STL 또는 이미지 소품을 추가합니다. 외부 텍스처나 MTL, BIN은 모델과 함께 선택하세요. 정적 메시를 사용하며 압축하지 않은 GLB를 권장합니다.
- **라이팅**에서 HDR 또는 단일 레이어 EXR 환경맵과 광원을 조절합니다. **로토**에서 인물 매트를 수정하고 **애니메이션**에서 위치, 회전, 크기 키를 편집합니다.
- 스페이스바로 재생하고 좌우 방향키로 한 프레임씩 이동합니다. 앱 상단 **가이드**에 상세 조작법이 있습니다.

## 저장과 출력

컷당 최대 240프레임, 작업용 프록시는 최대 960 × 540입니다. 자동 저장은 지원하지 않습니다. `.stillframe`에는 프록시, 인물 매트, 편집값과 불러온 에셋이 포함됩니다. 공유 전 프로젝트에 담긴 자료를 확인하세요. 원본 영상과 소리는 포함되지 않습니다.

원본 영상 재연결 합성은 브라우저에서 디코딩한 SDR 기준입니다. 투명 CG는 PNG, 전체 또는 선택 모델은 선형 sRGB RGBA Half EXR로 출력할 수 있습니다. EXR에는 뷰어 톤 매핑, 노출 EV, 로토 및 2D 그림자가 적용되지 않습니다.

## 구성과 고지

`index.html`, `style.css`, `studio.js`가 앱 소스입니다. `vendor`에는 브라우저용 라이브러리와 분할된 WebAssembly, 인물 분리 모델이 있습니다. 데이터 조각은 HTML에 선언된 순서대로 로드합니다. 라이선스 원문은 [licenses](licenses/)에 있습니다.

- [Three.js r174](https://github.com/mrdoob/three.js/tree/r174) 및 로더와 EXRExporter. 마지막 EXR 블록 길이와 압축 효율이 낮은 블록의 저장 방식을 수정했습니다.
- [OpenCV.js 4.10.0](https://github.com/TechStark/opencv-js) 및 [PP-HumanSeg](https://github.com/opencv/opencv_zoo/tree/main/models/human_segmentation_pphumanseg). OpenCV의 내장 WASM을 오프라인 실행용 데이터 파일로 분리했습니다.
- [ONNX Runtime Web 1.17.3](https://github.com/microsoft/onnxruntime/tree/v1.17.3), [JSZip 3.10.1](https://github.com/Stuk/jszip/tree/v3.10.1) (MIT), [fflate](https://github.com/101arrowz/fflate), [pako](https://github.com/nodeca/pako).
