#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "CombatComponent.generated.h"

class UCombatMoveData;
class UAnimMontage;
class ACharacter;
class UCombatSubsystem;

UENUM(BlueprintType)
enum class ECombatState : uint8 { Free, Attacking, Dodging, HitReact, Dead };

UENUM(BlueprintType)
enum class ECombatWindow : uint8
{
	Hit,        // hit checks run every tick while open
	Combo,      // the next buffered press chains into NextLight / NextHeavy
	Lunge,      // scripted forward step toward the target
	Invulnerable
};

UENUM(BlueprintType)
enum class ECombatInput : uint8 { None, Light, Heavy, Dodge, Skill, Ultimate };

DECLARE_DYNAMIC_MULTICAST_DELEGATE_FiveParams(FOnCombatHit, AActor*, Victim, float, Damage, bool, bCrit, FVector, Location, UCombatMoveData*, Move);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FOnCombatDamaged, float, Damage, AActor*, From);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnCombatPerfectDodge, AActor*, Attacker);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FOnCombatDeath);

// Drop on any Character (player or enemy). Drives montages, combo windows,
// input buffering, dodge with i-frames, hit resolution and reactions.
// Locomotion stays with the AnimBP (e.g. the Game Animation Sample's motion
// matching), and montages blend over it in an upper/full-body slot.
UCLASS(ClassGroup = (Combat), meta = (BlueprintSpawnableComponent))
class MOONSHADECOMBAT_API UCombatComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UCombatComponent();

	// ---------------- setup
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	bool bIsEnemy = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	TObjectPtr<UCombatMoveData> LightStarter;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	TObjectPtr<UCombatMoveData> HeavyStarter;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	TObjectPtr<UCombatMoveData> SkillMove;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	TObjectPtr<UCombatMoveData> UltimateMove;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Setup")
	float SkillCooldown = 7.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Health")
	float MaxHealth = 260.f;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Combat|Health")
	float Health = 260.f;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Combat|Health")
	float Energy = 0.f;

	// enemies: damage before a hit interrupts them while attacking
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Health")
	float SuperArmor = 0.f;

	// ---------------- dodge
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	TObjectPtr<UAnimMontage> DodgeForward;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	TObjectPtr<UAnimMontage> DodgeBackward;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float DodgeDistance = 600.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float DodgeDuration = 0.42f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float IFrames = 0.3f;

	// an enemy hit landing this soon after the dodge starts counts as perfect
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float PerfectWindow = 0.36f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float PerfectSlowScale = 0.18f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Dodge")
	float PerfectSlowDuration = 2.4f;

	// ---------------- reactions
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Reaction")
	TArray<TObjectPtr<UAnimMontage>> HitReacts;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Reaction")
	TObjectPtr<UAnimMontage> DeathMontage;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat|Reaction")
	float HitReactTime = 0.45f;

	// ---------------- events (bind VFX, UI, damage numbers in Blueprint)
	UPROPERTY(BlueprintAssignable) FOnCombatHit OnHit;
	UPROPERTY(BlueprintAssignable) FOnCombatDamaged OnDamaged;
	UPROPERTY(BlueprintAssignable) FOnCombatPerfectDodge OnPerfectDodge;
	UPROPERTY(BlueprintAssignable) FOnCombatDeath OnDeath;

	// ---------------- input (bind Enhanced Input actions to these)
	// Presses are buffered so a click slightly early still chains.
	UFUNCTION(BlueprintCallable, Category = "Combat")
	void PressInput(ECombatInput Input);

	// world-space move intent from the stick, used for dodge direction and target choice
	UFUNCTION(BlueprintCallable, Category = "Combat")
	void SetMoveIntent(FVector WorldDir) { MoveIntent = WorldDir.GetSafeNormal2D(); }

	// AI / scripted use
	UFUNCTION(BlueprintCallable, Category = "Combat")
	bool StartMove(UCombatMoveData* Move);

	UFUNCTION(BlueprintPure, Category = "Combat")
	ECombatState GetState() const { return State; }

	UFUNCTION(BlueprintPure, Category = "Combat")
	bool IsInvulnerable() const { return InvulnRemaining > 0.f || (State == ECombatState::Attacking && CurrentMove && IsUltimate()); }

	UFUNCTION(BlueprintPure, Category = "Combat")
	float GetSkillCooldown() const { return SkillCooldownRemaining; }

	// Called on the victim by the attacker. Returns true if damage was taken.
	bool ReceiveStrike(UCombatComponent* Attacker, const UCombatMoveData* Move, float Damage, const FVector& Dir);

	// ---- notify state hooks
	void BeginWindow(ECombatWindow Type, float Duration);
	void EndWindow(ECombatWindow Type);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	bool IsUltimate() const;
	void ProcessBuffer();
	bool ConsumeBuffered(ECombatInput Input, float Window);
	void StartDodge();
	void ResolveHits();
	void Die(const FVector& Dir);
	AActor* PickTarget(float MaxRange) const;
	void ReturnToFree();
	UFUNCTION() void HandleMontageEnded(UAnimMontage* Montage, bool bInterrupted);

	UPROPERTY() TObjectPtr<UCombatMoveData> CurrentMove;
	UPROPERTY() TObjectPtr<ACharacter> OwnerChar;
	TWeakObjectPtr<AActor> Target;
	TSet<TWeakObjectPtr<AActor>> HitThisWindow;
	TWeakObjectPtr<UCombatSubsystem> Subsystem;

	ECombatState State = ECombatState::Free;
	ECombatInput Buffered = ECombatInput::None;
	double BufferedAt = -100.0;
	FVector MoveIntent = FVector::ZeroVector;
	FVector DodgeDir = FVector::ForwardVector;
	FVector DodgeStart = FVector::ZeroVector;
	float StateTime = 0.f;
	float InvulnRemaining = 0.f;
	float SkillCooldownRemaining = 0.f;
	float ArmorDamage = 0.f;
	bool bComboWindow = false;
	bool bHitWindow = false;
	bool bLungeWindow = false;
	bool bLandedHit = false;
	bool bComboWasOpen = false;
	bool bMoveLocked = false;
	float LungeSpeed = 0.f;
	void LockMovement(bool bLock);
	bool InShape(const UCombatMoveData* Move, const FVector& Point, float Slack) const;
};
