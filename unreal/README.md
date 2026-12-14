# 월영 — 언리얼 엔진 5 버전

웹 데모(`../game`)에서 다듬은 전투 설계를 언리얼로 옮긴 것입니다. 움직임은 에픽의 **Game Animation Sample Project**(모션 매칭)를 기반으로 하고, 전투는 이 폴더의 `MoonshadeCombat` 플러그인이 맡습니다.

> 아직 실제 언리얼 에디터에서 컴파일해 보지 않은 코드입니다. 첫 빌드에서 나오는 오류는 PC를 연결한 뒤 함께 고칩니다.

## 1. 준비 (한 번만)
1. Epic Games 런처 → Unreal Engine **5.8** 설치
2. Windows: Visual Studio 2022 + "C++를 사용한 게임 개발" 워크로드
3. Fab에서 **Game Animation Sample Project**(무료) 받기 → 런처에서 새 프로젝트로 생성 (예: `Wolyoung`)
4. 프로젝트를 C++ 프로젝트로 바꾸기: 에디터 메뉴 *Tools → New C++ Class → None → 생성* (Source 폴더가 생깁니다)

## 1-1. 주인공 캐릭터 (애니풍, 실제 사람 비율)
명조를 품질 기준으로 삼되 디자인은 우리만의 오리지널로 만듭니다.
1. **VRoid Studio**(무료)에서 키 170cm 전후, 8등신 비율로 주인공 디자인 → `.vrm` 으로 내보내기
2. 프로젝트에 **VRM4U** 플러그인 설치 (https://github.com/ruyo/VRM4U, UE 버전에 맞는 릴리스) → `.vrm` 을 콘텐츠 브라우저에 끌어다 놓기 (툰 셰이더 머티리얼과 스켈레톤이 자동 생성)
3. IK Retargeter로 샘플 마네킹(UE5 Manny) → VRM 스켈레톤 리타깃. VRM4U가 만들어 주는 리타깃 에셋을 출발점으로 쓰면 됩니다
4. 샘플의 플레이어 BP에서 보이는 메시를 VRM 메시로 바꾸고, 마네킹 메시는 숨긴 채 애니메이션 소스로 남기기 (Leader Pose / Retarget Pose From Mesh). 이렇게 하면 모션 매칭 움직임이 그대로 주인공에게 입혀집니다
5. 검술 공격 몽타주도 같은 리타깃으로 옮긴 뒤 `Combat Window` 노티파이를 붙입니다

## 2. 플러그인 넣기
1. 이 저장소의 `unreal/Plugins/MoonshadeCombat` 폴더를 프로젝트의 `Plugins/` 아래로 복사
2. `.uproject` 우클릭 → *Generate Visual Studio project files* → 에디터 다시 열기 (자동 빌드)

## 3. 연결하기
| 무엇 | 어디에 |
|---|---|
| `Combat Component` | 플레이어 캐릭터 BP, 적 캐릭터 BP 모두 |
| `Enemy Brain Component` | 적 캐릭터 BP (AIController 빙의 + 레벨에 NavMesh 필요) |
| `Combat Window` 노티파이 스테이트 | 각 공격 몽타주: **Hit**(칼날이 지나가는 구간), **Combo**(다음 입력 연결), **Lunge**(전진), 필요하면 **Invulnerable** |
| 입력 | Enhanced Input 액션 → `PressInput(Light/Heavy/Dodge/Skill/Ultimate)`, 매 틱 `SetMoveIntent(카메라 기준 이동 방향)` |
| 몽타주 슬롯 | 샘플 AnimBP의 마지막에 `DefaultSlot`(또는 상체 슬롯) — 하체는 모션 매칭이 계속 움직임 |

이펙트(나이아가라), 효과음, 카메라 흔들림은 각 기술 데이터 에셋(`Combat Move Data`)에 지정합니다. 데미지 숫자와 UI는 `OnHit`, `OnDamaged`, `OnPerfectDodge` 이벤트에 블루프린트로 연결합니다.

## 4. 웹 데모와 같은 기술표 (시작값)
| 기술 | 재생속도 | 데미지 | 히트스톱 | 다음(약/강) |
|---|---|---|---|---|
| L1 대각 베기 | 1.55 | 14 | 0.055 | L2 / H |
| L2 수평 베기 | 1.5 | 15 | 0.06 | L3 / HF |
| L3 쌍검 내려치기 | 1.55 | 18 | 0.07 | L4 / HF |
| L4 쌍검 피니시 (띄우기) | 1.4 | 20 ×2 | 0.11 | L1 / HF |
| H 돌진 찌르기 (관통) | 1.7 | 30 | 0.1 | L2 / - |
| HF 내려찍기 (원형) | 1.6 | 38 | 0.13 | L1 / - |
| E 회오리 베기 (다단) | 1.75 | 12 ×5 | 0.035 | 쿨다운 7초 |
| R 월광낙하 (무적) | 1.0 | 110 | 0.2 | 게이지 100 |

회피: 거리 600cm, 0.42초, 무적 0.3초, 0.36초 안에 적 공격이 닿으면 완벽 회피(적 0.18배속, 2.4초).

## 구조
- `CombatComponent` 상태 머신(자유/공격/회피/피격/사망), 입력 버퍼, 공격 자석, 전진, 판정, 피격 반응
- `CombatSubsystem` 히트스톱(액터별 시간 지연), 완벽 회피 슬로모션(적만), 공격 토큰(동시에 2명)
- `EnemyBrainComponent` 접근 → 중거리 선회 → 토큰 받으면 공격
- `AnimNotifyState_CombatWindow` 몽타주 위에 판정/콤보/전진/무적 구간 표시
- `CombatMoveData` 기술 하나 = 몽타주 + 손맛 수치
