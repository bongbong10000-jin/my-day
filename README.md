# React + TypeScript + Vite

## 계정 복구 배포 설정

- 관리자 권한으로 `supabase login`을 실행한 뒤 `supabase functions deploy account-recovery --project-ref <PROJECT_REF>`로 기존 프로젝트에 배포합니다. 게스트 복구 요청을 받도록 프로젝트의 함수 설정을 사용합니다. 함수는 Supabase가 제공하는 `SUPABASE_URL`과 `SUPABASE_ANON_KEY`만 사용합니다.
- Authentication의 URL Configuration에서 프런트엔드 주소의 `?view=reset-password` 복구 경로와 PKCE가 추가하는 `sb_flow_id` 쿼리를 허용합니다. 복구 링크는 링크를 요청한 브라우저에서 엽니다.
- Authentication의 SMTP 설정에서 사용자 지정 SMTP를 활성화하고 발신 주소, 호스트, 포트, 사용자 이름, 비밀번호를 입력합니다. Magic Link 이메일 템플릿에 `{{ .Token }}`을 표시하고 비밀번호 재설정 템플릿에는 `{{ .ConfirmationURL }}`을 유지합니다.
- Authentication의 Phone 공급자를 활성화하고 SMS 공급자 자격 증명과 발신자를 구성합니다. 예를 들어 Twilio Verify를 사용하면 해당 계정 자격 증명과 Verify Service SID를 Supabase의 Phone 설정에 입력합니다. 자동 휴대폰 확인은 비활성화합니다. 사용자는 이메일 인증 후 가입 시 등록한 번호를 SMS로 확인해 복구용으로 연결합니다.
- Supabase Auth에서 OTP 만료 시간, 최소 재발송 간격, 요청 및 확인 한도를 설정합니다. 화면의 OTP 입력 유효시간은 최대 10분입니다. 휴대폰 연결과 이메일 재설정은 Auth가 요청을 수락한 뒤에만 60초 대기시간을 표시합니다. 공개 인증번호 요청은 계정 존재 여부를 보호하기 위해 동일하게 응답하며, 재발송 제한은 Auth 서버가 적용합니다.
- 발송 문제는 Logs Explorer의 Auth 로그와 `account-recovery` 함수 로그를 확인합니다. 함수 로그는 Auth 오류 코드, 상태, 요청 ID를 기록하며 수신 주소, 전화번호, 인증번호는 기록하지 않습니다.

## 개인정보 수정 배포 설정

- 기존 Supabase 프로젝트에 `20261207000000_verified_profile_phone_changes.sql` 마이그레이션을 적용합니다. 새 전화번호가 Auth에서 인증될 때 기존 `profiles.phone`을 같은 트랜잭션에서 갱신합니다.
- Authentication에서 Phone과 SMS 공급자를 구성하고 자동 휴대폰 확인을 끕니다. 앱은 마이그레이션과 SMS 설정을 확인한 후에만 전화번호 인증 요청을 보냅니다.

## 카카오맵 지역명 조회 배포 설정

1. [카카오디벨로퍼스](https://developers.kakao.com/) 앱 관리에서 `카카오맵 무료 쿼터` 배지가 표시되는 앱을 확인합니다. 처음 설정하는 경우 사용할 앱의 **카카오맵 → 사용 설정 → 상태**를 켠 뒤 배지를 확인합니다. REST API 키를 발급받고 유료 API, 비즈월렛 자동결제는 활성화하지 않습니다. [사용 방법](https://developers.kakao.com/docs/ko/kakaomap/common) · [무료 쿼터](https://developers.kakao.com/docs/ko/getting-started/quota)
2. 기존 Supabase 프로젝트에 `20261208010000_region_lookup_limits.sql`을 적용합니다. 이 마이그레이션은 지역명 조회의 사용량과 차단 상태에만 적용됩니다. 운영 프로젝트와 연결된 상태에서 미적용 마이그레이션을 먼저 확인한 뒤 적용합니다.
3. Supabase Dashboard의 **Edge Functions → Secrets**에서 `KAKAO_REST_API_KEY`와 `REGION_ALLOWED_ORIGINS`를 등록합니다. 허용 출처는 스킴과 포트까지 포함한 정확한 Origin을 쉼표로 구분합니다. 예를 들어 `https://my-day.example,http://localhost:5173`이며 경로와 마지막 슬래시는 생략합니다. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`는 기존 Supabase 런타임 값을 사용합니다. 프런트엔드는 기존 `VITE_SUPABASE_URL`과 `VITE_SUPABASE_PUBLISHABLE_KEY`만 사용합니다. [Supabase 함수 시크릿](https://supabase.com/docs/guides/functions/secrets)
4. 리포지토리에서 `supabase functions deploy region-name --project-ref <PROJECT_REF>`를 실행합니다. 함수 내부에서 일기 요청의 Supabase 사용자 토큰을 확인하며 비로그인 요청은 홈에서만 허용합니다. 프런트엔드도 함께 배포한 뒤 홈 위치 사용, 최근 일기와 기존 좌표 일기의 지역명 조회, 직접 입력한 장소 표시, 과거 날씨를 확인합니다.

지역명 요청은 한국 시간 기준 전체 일 1,000건, 로그인 계정당 분 10건·일 50건, 모든 게스트 합산 분 3건·일 30건으로 제한합니다. 카카오가 쿼터 초과를 반환하면 한국 시간으로 다음 달이 시작될 때까지 새 요청을 차단합니다. 카카오 앱 전체 월간 사용량은 앱 관리의 **쿼터** 메뉴에서 확인합니다. 같은 좌표의 동시 요청은 공유하고, 최근 일기는 최대 두 건, 목록은 사용자가 선택한 항목만 조회합니다. [쿼터 문서](https://developers.kakao.com/docs/ko/getting-started/quota)

카카오가 반환한 법정동·읍·면은 조회한 화면에 표시합니다. HTTP 응답에는 `Cache-Control: no-store`를 설정합니다. 일기는 사용자 입력 장소나 기존 좌표를 사용합니다. [서비스 약관](https://developers.kakao.com/terms/ko/site-terms) · [운영 정책](https://developers.kakao.com/terms/ko/site-policies) · [로컬 API 저장·출처 답변](https://devtalk.kakao.com/t/api/151963) · [로컬 API 단기 캐시 답변](https://devtalk.kakao.com/t/api-llm-place-url-webview/151545)

운영 개인정보 처리방침에는 현재 위치와 저장 좌표의 수집·이용 목적, 일기 좌표의 보유·삭제 기준, Supabase의 처리 범위, 카카오맵과 Open-Meteo에 전달되는 항목 및 목적, 동의 거부 방법과 지역명·날씨 조회에 미치는 영향을 반영합니다. 제3자 제공에 해당하면 수신자별 보유 기간과 동의 고지 항목을 확인하고, 국외 이전에 해당하면 처리 국가, 이전 시점과 방식 등 적용 항목을 운영 정보로 확정합니다. [카카오 개인정보 처리방침](https://business.kakao.com/policy/privacy) · [개인정보 보호법 국외 이전 조항](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029334869)

기존 과거 날씨의 `diary-place-search` 경로는 별도 정책 검토가 필요합니다. 사용자가 카카오 키워드 검색 결과를 고르면 해당 좌표를 Open-Meteo로 전달하고 `historical_latitude`, `historical_longitude`에 보관할 수 있습니다. 운영에 이 경로를 포함하려면 좌표 출처와 사용 권한을 확인해야 합니다. [카카오 로컬 API 검색 결과 저장 범위](https://devtalk.kakao.com/t/api/152721)

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
