#include "CombatSubsystem.h"
#include "CombatComponent.h"
#include "GameFramework/Actor.h"
#include "Misc/App.h"

void UCombatSubsystem::HitStop(const TArray<AActor*>& Actors, float Duration)
{
	for (AActor* A : Actors)
	{
		if (!A) continue;
		float& T = Frozen.FindOrAdd(A);
		T = FMath::Max(T, Duration);
	}
	RefreshDilation();
}

void UCombatSubsystem::EnemySlowMotion(float Scale, float Duration)
{
	SlowScale = Scale;
	SlowRemaining = FMath::Max(SlowRemaining, Duration);
	RefreshDilation();
}

bool UCombatSubsystem::TakeToken(UCombatComponent* Who)
{
	if (Tokens.Contains(Who)) return true;
	// drop tokens held by destroyed components
	for (auto It = Tokens.CreateIterator(); It; ++It) if (!It->IsValid()) It.RemoveCurrent();
	if (Tokens.Num() >= MaxAttackTokens) return false;
	Tokens.Add(Who);
	return true;
}

void UCombatSubsystem::ReleaseToken(UCombatComponent* Who)
{
	Tokens.Remove(Who);
}

void UCombatSubsystem::Tick(float DeltaTime)
{
	// world delta is real time here: we only dilate actors, never the world
	const float Real = FApp::GetDeltaTime();
	bool bChanged = false;
	for (auto It = Frozen.CreateIterator(); It; ++It)
	{
		It.Value() -= Real;
		if (It.Value() <= 0.f || !It.Key().IsValid()) { It.RemoveCurrent(); bChanged = true; }
	}
	if (SlowRemaining > 0.f)
	{
		SlowRemaining -= Real;
		if (SlowRemaining <= 0.f) bChanged = true;
	}
	if (bChanged || Frozen.Num() > 0) RefreshDilation();
}

void UCombatSubsystem::RefreshDilation()
{
	for (const TWeakObjectPtr<UCombatComponent>& W : Components)
	{
		UCombatComponent* C = W.Get();
		if (!C || !C->GetOwner()) continue;
		AActor* Owner = C->GetOwner();
		float D = 1.f;
		if (C->bIsEnemy && SlowRemaining > 0.f) D = SlowScale;
		if (Frozen.Contains(Owner)) D = 0.03f; // tiny, not zero: zero stalls montage notifies
		Owner->CustomTimeDilation = D;
	}
}
