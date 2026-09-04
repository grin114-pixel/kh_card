# 경호 카드

Supabase 기반 PWA. Nest Egg 메인(카드 목록·상세)을 참고하되, 로그인과 마이너스 포함 모드는 없습니다.

## 시작하기

1. Supabase SQL Editor에서 `migration.sql` 실행 → `kh_card_cards` 테이블 생성
2. `.env`에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 설정
3. `1-패키지-설치.bat` 또는 `npm install`
4. `2-앱-실행.bat` 또는 `npm run dev` → `http://localhost:5189`

## 기능

- 카드 목록 / 생성 / 이름 수정 / 삭제
- 상세: 내용·금액 표, 합계(자동·수동), 행 추가·이동·삭제
- PWA 설치 가능
