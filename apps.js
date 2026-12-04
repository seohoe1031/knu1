/* 기능별 앱 목록 — 허브(knu1/)는 전부, knu1/<path>/ 는 그 앱 화면만 보여 준다.
   주소를 바꾸려면: 여기 path 를 고치고 `python3 make_apps.py` (폴더·manifest 를 다시 만들고, 목록에 없는 옛 폴더는 지움).
   sem: 그 학기로 고정 (학기 버튼 숨김). hub: 학기 허브 (그 학기 앱을 탭으로 모두).
   views: 앱 본체(app.html)의 화면 이름 — timetable, syl(2학기 강의계획서 과목 전부), prof, sem1p, sem1, sem1d, gichul, knuts, tools
   quiz: 기출 풀이 앱 — 본체 대신 비공개 저장소 _자동관리/quiz/app.html 을 연다(과목은 _자동관리/quiz/index.json). 허브 탭에는 없고 「앱 링크」에만 */
window.KNU1_APPS = [
  { path: '1',           sem: 1, hub: true, name: '1학기',            desc: '1학기 앱 모두',                       views: ['sem1p', 'sem1', 'gichul', 'sem1d'] },
  { path: '1/syllabus',  sem: 1, name: '1학기 강의계획서',    desc: '1학기 과목별 강의계획서',              views: ['sem1p'] },
  { path: '1/reviews',   sem: 1, name: '1학기 수업 후기',     desc: '1학기 수업·교수님 후기',               views: ['sem1'] },
  { path: '1/gichul',    sem: 1, name: '1학기 기출·학습자료', desc: '1학기 문제지 · 해설지 · 학습자료',      views: ['gichul'] },
  { path: '1/files',     sem: 1, name: '1학기 자료 정리',     desc: '1학기 과목별 자료 · 과목 전체 내려받기', views: ['sem1d'] },

  { path: '2',           sem: 2, hub: true, name: '2학기',            desc: '2학기 앱 모두',                       views: ['timetable', 'syl', 'prof', 'gichul', 'knuts'] },
  { path: '2/timetable', sem: 2, name: '2학기 시간표',        desc: '시간표 · 교수님 · 날짜별 메모 · 시험 D-day', views: ['timetable'] },
  { path: '2/syllabus',  sem: 2, name: '2학기 강의계획서',    desc: '2학기 강의계획서 연도별 비교',          views: ['syl'] },
  { path: '2/reviews',   sem: 2, name: '2학기 수업 후기',     desc: '2학기 수업·교수님 후기',               views: ['prof'] },
  { path: '2/gichul',    sem: 2, name: '2학기 기출·학습자료', desc: '2학기 문제지 · 해설지 · 학습자료',      views: ['gichul'] },
  { path: '2/quiz',      sem: 2, name: '2학기 기출 풀이',     desc: '기출·변형문제 풀어 보기 · 수업별 · 오답 모아 보기', views: ['quiz'] },
  { path: '2/knuts',     sem: 2, name: '2학기 전사본',        desc: '수업 녹음 전사본 · 문장 눌러 녹음 듣기', views: ['knuts'] },

  /* 친구 공유용: open — 로그인 화면 대신 이름(한글 2~4자 실명)만 받고 들어감(관리자는 「앱 링크」 👥 에서 보고 「삭제」로 차단 — Supabase 6_visit_blocks.sql). 공통 비밀번호는 안 묻고, 이 앱만의 🔒 비밀번호를 정하면 이름과 함께 그것을 물음.
     qsubj: 그 과목만. qlecs: 수업 번호 범위(예 01-31, 그 수업 기출은 어느 시험이든 다) · qexams: 시험(공백 구분)만. qart: 변형문제용 Claude 아티팩트 주소.
     qdata: 원본 저장소 대신 이 앱 폴더 안 복사본만 읽음(원본 저장소의 _자동관리/tools/build_share.py 가 만듦 — 범위를 바꾸면 거기 SHARES 도 같이) */
  { path: 'share/psy1',  sem: 2, name: '정신건강의학 1차 기출', desc: '정신건강의학 1차 범위(1~31강) 2023–2025 기출 풀이', views: ['quiz'], open: true,
    qdata: 'data/', qsubj: '정신건강의학', qlecs: '01-31', qtitle: '정신건강의학 1차 기출', qart: '' },

  { path: 'pdf',         name: 'PDF 압축',            desc: 'PDF 용량 줄이기 (회원 전용)',          views: ['tools'] },
];
