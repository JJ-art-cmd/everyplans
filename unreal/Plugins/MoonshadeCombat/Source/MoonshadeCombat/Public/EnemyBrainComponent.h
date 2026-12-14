#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "EnemyBrainComponent.generated.h"

class UCombatMoveData;
class UCombatComponent;

// Simple melee AI: close in, hover at mid range, and attack only when the
// world grants an attack token, so the player is never swarmed off-screen.
// Needs an AIController possessing the pawn and a NavMesh in the level.
UCLASS(ClassGroup = (Combat), meta = (BlueprintSpawnableComponent))
class MOONSHADECOMBAT_API UEnemyBrainComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UEnemyBrainComponent();

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "AI")
	TArray<TObjectPtr<UCombatMoveData>> Attacks;

	// optional jump-in attack used from mid range (elites)
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "AI")
	TObjectPtr<UCombatMoveData> GapCloser;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "AI")
	float AttackRange = 240.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "AI")
	float HoverRange = 340.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "AI")
	FVector2D CooldownRange = FVector2D(2.2f, 4.0f);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void BeginPlay() override;

private:
	TWeakObjectPtr<UCombatComponent> Combat;
	float Cooldown = 1.5f;
	float RepathTimer = 0.f;
	float StrafeSign = 1.f;
};
