# 윤종국 ♥ 조경진 결혼식 퀴즈

2026년 12월 19일 롯데호텔월드 3F 크리스탈볼룸, 신랑 윤종국과 신부 조경진의 결혼식 모바일 청첩장 톤에 맞춘 **실시간 하객 참여 퀴즈**입니다. 외부 라이브러리·CDN 없이 HTML/CSS/JS만으로 동작하며, QR 코드도 자체 생성합니다.

## 화면 주소

| 화면 | 주소 | 설명 |
| --- | --- | --- |
| 메인 (예식장 스크린) | `https://gangzinii.github.io/wedding-quiz/?mode=host` | QR·문제·정답·최종 순위, 오른쪽 실시간 랭킹 |
| 하객 (QR) | `https://gangzinii.github.io/wedding-quiz/?mode=guest` | 닉네임 입력 → 2지선다 / 초성 답안 제출 |
| 문제 관리 | `https://gangzinii.github.io/wedding-quiz/?mode=admin` | 질문·보기·정답·배점 편집, JSON 내보내기 |

기본(파라미터 없음)은 메인 화면입니다.

## 사용 흐름

1. **문제 관리**에서 질문을 준비합니다. 유형은 `2지선다`(보기 A/B + 정답) 또는 `초성 퀴즈`(초성 힌트 + 정답, 쉼표로 복수 정답). 문제마다 배점을 자유롭게 정할 수 있습니다.
2. **메인 화면**을 예식장 스크린에 띄웁니다. 대기 화면의 QR을 하객이 찍으면 하객 화면이 열립니다.
3. 하객은 닉네임만 입력하고 입장합니다. 같은 닉네임으로 다시 들어오면 점수가 이어집니다.
4. 하단 컨트롤 바에서 `다음 문제 →` · `정답 공개` · `최종 결과`를 진행합니다. `정답 공개`를 누르면 점수가 확정되고, 오른쪽 랭킹과 하객 폰에 결과가 표시됩니다.

## 실시간 동기화

- **로컬 모드 (기본)**: `localStorage` + `BroadcastChannel`. 같은 브라우저의 탭끼리 즉시 동기화되므로 리허설·테스트에 적합합니다.
- **Firebase 모드 (실제 식장)**: [Firebase 콘솔](https://console.firebase.google.com)에서 **Realtime Database**를 만들고, 규칙을 예식 동안만 아래처럼 열어 둡니다.

  ```json
  { "rules": { ".read": true, ".write": true } }
  ```

  데이터베이스 URL(`https://xxxx-default-rtdb.firebaseio.com`)을 **설정** 창에 붙여넣으면 하객 각자의 폰과 메인 화면이 실시간으로 연결됩니다. REST API + SSE 스트리밍을 사용하며, 스트림이 막힌 환경에서는 자동으로 짧은 주기 폴링으로 전환됩니다.

  주소는 `?db=https://xxxx-default-rtdb.firebaseio.com` 형태로 URL에 붙여도 됩니다. 이 경우 QR에도 그대로 담깁니다.

## 안전 장치

- 하객 화면에는 호스트·관리자로 가는 버튼이 없습니다.
- `alert` / `confirm` / `prompt`를 쓰지 않고, 모든 확인은 페이지 안 UI로 처리합니다.
- 닉네임·답안 등 사용자 입력은 `textContent`로만 그립니다.
- 아이폰 홈 인디케이터·미니앱 탭바를 고려해 `env(safe-area-inset-bottom)` 패딩을 적용했습니다.

## 파일

- `index.html` — 화면 셸
- `styles.css` — 청첩장 톤 디자인 (아이보리·베이지·토프·세이지)
- `qr.js` — 자체 내장 QR 생성기 (바이트 모드, 오류정정 M, 버전 1~10)
- `store.js` — 로컬/Firebase 상태 동기화
- `app.js` — 호스트·하객·관리자 화면 로직
