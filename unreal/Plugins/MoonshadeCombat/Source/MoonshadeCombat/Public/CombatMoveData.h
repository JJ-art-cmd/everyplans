#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "CombatMoveData.generated.h"

class UAnimMontage;
class UNiagaraSystem;
class USoundBase;
class UCameraShakeBase;

UENUM(BlueprintType)
enum class ECombatHitShape : uint8
{
	// cone in front of the attacker (Range + ArcDegrees)
	Arc,
	// circle around a point in front of the attacker (Radius, CenterForward)
	Radius
};

// One move: a montage plus everything that makes the hit feel right.
// Hit timing comes from "Combat Window: Hit" notify states placed on the montage,
// so designers line the hit up with the blade by scrubbing the animation.
UCLASS(BlueprintType)
class MOONSHADECOMBAT_API UCombatMoveData : public UPrimaryDataAsset
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Animation")
	TObjectPtr<UAnimMontage> Montage;

	// Most source clips are authored slow; 1.4-1.7 reads snappy.
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Animation")
	float PlayRate = 1.5f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Animation")
	float BlendIn = 0.08f;

	// ---- damage
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Damage")
	float Damage = 14.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Damage", meta = (ClampMin = 0, ClampMax = 1))
	float CritChance = 0.15f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Damage")
	float CritMultiplier = 1.8f;

	// finishers and ultimates break enemy super armour
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Damage")
	bool bBreaksArmor = false;

	// ---- hit shape
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit Shape")
	ECombatHitShape Shape = ECombatHitShape::Arc;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit Shape", meta = (EditCondition = "Shape == ECombatHitShape::Arc"))
	float Range = 290.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit Shape", meta = (EditCondition = "Shape == ECombatHitShape::Arc"))
	float ArcDegrees = 150.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit Shape", meta = (EditCondition = "Shape == ECombatHitShape::Radius"))
	float Radius = 380.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit Shape", meta = (EditCondition = "Shape == ECombatHitShape::Radius"))
	float CenterForward = 160.f;

	// ---- reaction
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Reaction")
	float Knockback = 300.f;

	// upward launch speed (cm/s); 0 = ground hit
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Reaction")
	float Launch = 0.f;

	// ---- movement
	// scripted forward step during "Combat Window: Lunge"; stops short of the target
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Movement")
	float LungeDistance = 180.f;

	// passes through targets instead of stopping in front of them (dash thrust)
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Movement")
	bool bPierce = false;

	// how far to look for a target to turn toward when the move starts
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Movement")
	float MagnetRange = 650.f;

	// ---- feel
	// real-time freeze on contact, applied to attacker and victim
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	float HitStop = 0.06f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	TSubclassOf<UCameraShakeBase> HitShake;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	float ShakeScale = 0.3f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	TObjectPtr<UNiagaraSystem> HitEffect;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	TObjectPtr<USoundBase> HitSound;

	// spawned at the attacker when the move starts (wind-up glint for enemies)
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	TObjectPtr<UNiagaraSystem> StartEffect;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feel")
	TObjectPtr<USoundBase> StartSound;

	// ---- chaining
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Chain")
	TObjectPtr<UCombatMoveData> NextLight;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Chain")
	TObjectPtr<UCombatMoveData> NextHeavy;

	// dodge may cancel the move at any time (false: only after the first hit lands)
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Chain")
	bool bDodgeCancelAnytime = true;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Chain")
	float EnergyGain = 5.f;

	// the player is invulnerable for the whole move (ultimate)
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Chain")
	bool bInvulnerable = false;
};
