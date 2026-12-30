# Pippa's Medieval Village Explorer (`3d_game_test`)

Three.js + Blender로 제작한 3D 중세 마을(**올더브룩 마을**) 탐험 웹 게임입니다.

🌐 **웹에서 바로 플레이:** https://alphacodingosan-afk.github.io/3d_game_test/

## 주요 기능
- **중세 마을 탐험**: Quaternius `MedievalVillage` 모듈 키트와 Blender 커스텀 에셋(석조 분수, 참나무·전나무, 철제 가로등, 실내 가구 10종)으로 구성된 다층 중세 도시
- **4단계 GLSL 분수 물 셰이더**: 프레넬 파동 수면, 포물선 물줄기, 넘치는 물막 커튼, 360개 물보라 파티클
- **168종 캐릭터 모션**: Pippa 캐릭터 이동·점프 및 `E` 키 랜덤 동작(댄스·감정표현·파쿠르·무술·마법·검술)
- **마을 축제 미니게임**: 황금 축제 등불 10개 찾기, 주민 NPC 5명(아키라 포함) 대화, 강아지·고양이 쓰다듬기 및 강아지 동행 시스템

## 조작법
- `W A S D` / 방향키: 이동 (`Shift` 질주, `C` 걷기/달리기 전환)
- `Space`: 점프
- `E`: 랜덤 동작 (주변 NPC·동물이 반응합니다!)
- `F`: NPC 대화 · 강아지/고양이 쓰다듬기
- `마우스 드래그 / 휠`: 카메라 회전 및 줌
- `R`: 시작 지점으로 위치 초기화

## 로컬 실행
```bash
npm install
npm run dev
```
