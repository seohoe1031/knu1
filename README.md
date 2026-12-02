# 본과 1학년 (웹앱 껍데기)

로그인 화면과 홈 화면 아이콘만 있는 공개 저장소입니다. 시간표·후기·기출 같은 내용은 여기 없고,
초대받은 사람이 GitHub로 로그인하면 비공개 저장소에서 앱 본체를 읽어 옵니다.

- `config.js` — Supabase 주소와 공개 키(anon key). 공개돼도 되는 값입니다.
- `shell.js` — 로그인, 회원 확인, 본체 불러오기, 저장 공간 연결
- `manifest.webmanifest`, `sw.js`, `icons/` — 홈 화면에 추가했을 때 앱처럼 열리게
- `CNAME` — 내 도메인

## 기능별 앱
`apps.js` 의 목록대로 학기별·기능별 앱이 있습니다. 허브 `knu1/` 은 전부, `knu1/1/`·`knu1/2/` 는 그 학기 앱 모두,
`knu1/2/gichul/` 같은 주소는 그 화면만 보여 줍니다(로그인은 모든 앱이 함께 씀). 허브 머리의 「앱 링크」에서 주소를 복사·공유합니다.
- 주소나 이름을 바꾸려면 `apps.js` 를 고치고 `python3 make_apps.py` — 앱 폴더(`index.html`, `manifest.webmanifest`)를 다시 만듭니다.
- 앱 본체는 그대로 `app.html` 하나이고, 껍데기가 `window.APP_ONLY`(보여 줄 화면)·`window.APP_SEM`(학기)을 넘깁니다.
- `2/quiz`(기출 풀이)는 앱 본체 대신 비공개 저장소의 `_자동관리/quiz/app.html` 을 엽니다. 과목은 `_자동관리/quiz/index.json`, 풀이 기록은 Supabase `docs` 의 `quiz` 모음(사람마다 따로).
- 둘러보기 비밀번호: 공통(`settings/guest`) + 앱마다 따로(`settings/guest@<앱 path>`, 예: `guest@2/quiz`). 관리자가 「앱 링크」 창의 🔒 에서 정한다. 따로 정한 앱은 그 비밀번호만, 아니면 공통을 묻는다.
