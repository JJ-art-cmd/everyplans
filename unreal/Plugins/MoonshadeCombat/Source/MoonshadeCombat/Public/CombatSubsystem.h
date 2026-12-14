#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "CombatSubsystem.generated.h"

class UCombatComponent;

// World-level combat timing: hit-stop, enemy slow motion after a perfect
// dodge, and attack tokens so only a few enemies swing at once.
// Timers here run on real (undilated) time.
UCLASS()
class MOONSHADECOMBAT_API UCombatSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	// Freeze these actors for Duration real seconds (keeps the longest request).
	UFUNCTION(BlueprintCallable, Category = "Combat")
	void HitStop(const TArray<AActor*>& Actors, float Duration);

	// Slow every enemy to Scale for Duration real seconds; the player keeps full speed.
	UFUNCTION(BlueprintCallable, Category = "Combat")
	void EnemySlowMotion(float Scale, float Duration);

	UFUNCTION(BlueprintPure, Category = "Combat")
	bool IsSlowMotionActive() const { return SlowRemaining > 0.f; }

	bool TakeToken(UCombatComponent* Who);
	void ReleaseToken(UCombatComponent* Who);

	void Register(UCombatComponent* C) { Components.AddUnique(C); }
	void Unregister(UCombatComponent* C) { Components.Remove(C); Tokens.Remove(C); }
	const TArray<TWeakObjectPtr<UCombatComponent>>& GetComponents() const { return Components; }

	UPROPERTY(EditAnywhere, Category = "Combat")
	int32 MaxAttackTokens = 2;

	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(UCombatSubsystem, STATGROUP_Tickables); }

private:
	void RefreshDilation();

	TMap<TWeakObjectPtr<AActor>, float> Frozen;
	TArray<TWeakObjectPtr<UCombatComponent>> Components;
	TSet<TWeakObjectPtr<UCombatComponent>> Tokens;
	float SlowRemaining = 0.f;
	float SlowScale = 1.f;
};
