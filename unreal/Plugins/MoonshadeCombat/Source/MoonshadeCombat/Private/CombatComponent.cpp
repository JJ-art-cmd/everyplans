#include "CombatComponent.h"
#include "CombatMoveData.h"
#include "CombatSubsystem.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/CapsuleComponent.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "Camera/CameraShakeBase.h"
#include "NiagaraFunctionLibrary.h"
#include "Kismet/GameplayStatics.h"
#include "Engine/World.h"

namespace
{
	constexpr float BufferWindow = 0.4f;
}

UCombatComponent::UCombatComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
}

void UCombatComponent::BeginPlay()
{
	Super::BeginPlay();
	OwnerChar = Cast<ACharacter>(GetOwner());
	Health = MaxHealth;
	if (UWorld* W = GetWorld())
	{
		Subsystem = W->GetSubsystem<UCombatSubsystem>();
		if (Subsystem.IsValid()) Subsystem->Register(this);
	}
	if (OwnerChar && OwnerChar->GetMesh() && OwnerChar->GetMesh()->GetAnimInstance())
	{
		OwnerChar->GetMesh()->GetAnimInstance()->OnMontageEnded.AddDynamic(this, &UCombatComponent::HandleMontageEnded);
	}
}

void UCombatComponent::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Subsystem.IsValid()) Subsystem->Unregister(this);
	Super::EndPlay(Reason);
}

bool UCombatComponent::IsUltimate() const
{
	return CurrentMove && CurrentMove->bInvulnerable;
}

// ------------------------------------------------------------------ input

void UCombatComponent::PressInput(ECombatInput Input)
{
	Buffered = Input;
	BufferedAt = GetWorld() ? GetWorld()->GetRealTimeSeconds() : 0.0;
	ProcessBuffer();
}

bool UCombatComponent::ConsumeBuffered(ECombatInput Input, float Window)
{
	if (Buffered != Input) return false;
	if (GetWorld()->GetRealTimeSeconds() - BufferedAt > Window) { Buffered = ECombatInput::None; return false; }
	Buffered = ECombatInput::None;
	return true;
}

void UCombatComponent::ProcessBuffer()
{
	if (Buffered == ECombatInput::None || State == ECombatState::Dead) return;

	auto TrySkill = [this]() -> bool
	{
		if (SkillMove && SkillCooldownRemaining <= 0.f && ConsumeBuffered(ECombatInput::Skill, BufferWindow))
		{
			SkillCooldownRemaining = SkillCooldown;
			return StartMove(SkillMove);
		}
		return false;
	};
	auto TryUlt = [this]() -> bool
	{
		if (UltimateMove && Energy >= 100.f && ConsumeBuffered(ECombatInput::Ultimate, BufferWindow))
		{
			Energy = 0.f;
			return StartMove(UltimateMove);
		}
		return false;
	};

	switch (State)
	{
	case ECombatState::Free:
		if (ConsumeBuffered(ECombatInput::Light, BufferWindow)) StartMove(LightStarter);
		else if (ConsumeBuffered(ECombatInput::Heavy, BufferWindow)) StartMove(HeavyStarter);
		else if (ConsumeBuffered(ECombatInput::Dodge, BufferWindow)) StartDodge();
		else if (!TrySkill()) TryUlt();
		break;

	case ECombatState::Attacking:
		if (!IsUltimate() && (CurrentMove->bDodgeCancelAnytime || bLandedHit) && ConsumeBuffered(ECombatInput::Dodge, BufferWindow))
		{
			StartDodge();
			break;
		}
		if (bComboWindow)
		{
			if (CurrentMove->NextLight && ConsumeBuffered(ECombatInput::Light, BufferWindow)) StartMove(CurrentMove->NextLight);
			else if (CurrentMove->NextHeavy && ConsumeBuffered(ECombatInput::Heavy, BufferWindow)) StartMove(CurrentMove->NextHeavy);
			else if (!IsUltimate() && CurrentMove != SkillMove && !TrySkill()) TryUlt();
		}
		break;

	case ECombatState::Dodging:
		if (StateTime > DodgeDuration * 0.55f)
		{
			if (ConsumeBuffered(ECombatInput::Light, BufferWindow)) StartMove(LightStarter);
			else if (ConsumeBuffered(ECombatInput::Heavy, BufferWindow)) StartMove(HeavyStarter);
			else if (ConsumeBuffered(ECombatInput::Dodge, BufferWindow)) StartDodge();
		}
		break;

	case ECombatState::HitReact:
		if (StateTime > HitReactTime * 0.85f && ConsumeBuffered(ECombatInput::Dodge, BufferWindow)) StartDodge();
		break;

	default: break;
	}
}

// ------------------------------------------------------------------ moves

bool UCombatComponent::StartMove(UCombatMoveData* Move)
{
	if (!Move || !Move->Montage || !OwnerChar || State == ECombatState::Dead) return false;
	UAnimInstance* Anim = OwnerChar->GetMesh() ? OwnerChar->GetMesh()->GetAnimInstance() : nullptr;
	if (!Anim) return false;

	CurrentMove = Move;
	State = ECombatState::Attacking;
	StateTime = 0.f;
	bComboWindow = bHitWindow = bLungeWindow = bLandedHit = bComboWasOpen = false;
	HitThisWindow.Reset();
	ArmorDamage = 0.f;
	LockMovement(true);

	Target = PickTarget(Move->MagnetRange);
	if (!Target.IsValid() && !MoveIntent.IsNearlyZero())
	{
		OwnerChar->SetActorRotation(MoveIntent.Rotation());
	}
	if (Move->bInvulnerable) InvulnRemaining = FMath::Max(InvulnRemaining, 99.f);
	else if (InvulnRemaining > 50.f) InvulnRemaining = 0.3f; // chained out of the ultimate

	Anim->Montage_Play(Move->Montage, Move->PlayRate);

	if (Move->StartEffect)
	{
		UNiagaraFunctionLibrary::SpawnSystemAttached(Move->StartEffect, OwnerChar->GetMesh(), NAME_None, FVector(0, 0, 150), FRotator::ZeroRotator, EAttachLocation::KeepRelativeOffset, true);
	}
	if (Move->StartSound) UGameplayStatics::PlaySoundAtLocation(this, Move->StartSound, OwnerChar->GetActorLocation());
	return true;
}

void UCombatComponent::StartDodge()
{
	if (!OwnerChar) return;
	UAnimInstance* Anim = OwnerChar->GetMesh() ? OwnerChar->GetMesh()->GetAnimInstance() : nullptr;

	if (State == ECombatState::Attacking && CurrentMove && CurrentMove->bInvulnerable) InvulnRemaining = 0.f;
	State = ECombatState::Dodging;
	StateTime = 0.f;
	bComboWindow = bHitWindow = bLungeWindow = false;
	CurrentMove = nullptr;
	LockMovement(true);

	UAnimMontage* M = DodgeForward;
	if (!MoveIntent.IsNearlyZero())
	{
		// commit instantly: a dodge has to answer the stick the same frame
		DodgeDir = MoveIntent;
		OwnerChar->SetActorRotation(DodgeDir.Rotation());
	}
	else
	{
		DodgeDir = -OwnerChar->GetActorForwardVector().GetSafeNormal2D();
		M = DodgeBackward ? DodgeBackward.Get() : DodgeForward.Get();
	}
	DodgeStart = OwnerChar->GetActorLocation();
	InvulnRemaining = FMath::Max(InvulnRemaining, IFrames);
	if (Anim && M) Anim->Montage_Play(M, 1.f);
}

void UCombatComponent::ReturnToFree()
{
	if (State == ECombatState::Dead) return;
	if (IsUltimate()) InvulnRemaining = 0.3f;
	State = ECombatState::Free;
	StateTime = 0.f;
	CurrentMove = nullptr;
	bComboWindow = bHitWindow = bLungeWindow = false;
	LockMovement(false);
	if (bIsEnemy && Subsystem.IsValid()) Subsystem->ReleaseToken(this);
}

void UCombatComponent::LockMovement(bool bLock)
{
	if (bLock == bMoveLocked || !OwnerChar) return;
	bMoveLocked = bLock;
	if (AController* C = OwnerChar->GetController())
	{
		C->SetIgnoreMoveInput(bLock);
		if (bLock) C->StopMovement();
	}
}

void UCombatComponent::HandleMontageEnded(UAnimMontage* Montage, bool bInterrupted)
{
	if (bInterrupted) return; // a new move took over
	if (State == ECombatState::Attacking && CurrentMove && CurrentMove->Montage == Montage) ReturnToFree();
}

// ------------------------------------------------------------------ windows (from anim notify states)

void UCombatComponent::BeginWindow(ECombatWindow Type, float Duration)
{
	switch (Type)
	{
	case ECombatWindow::Hit: bHitWindow = true; HitThisWindow.Reset(); ResolveHits(); break;
	case ECombatWindow::Combo: bComboWindow = true; bComboWasOpen = true; ProcessBuffer(); break;
	case ECombatWindow::Lunge:
		if (CurrentMove)
		{
			bLungeWindow = true;
			const float RealDur = FMath::Max(0.02f, Duration / FMath::Max(0.1f, CurrentMove->PlayRate));
			LungeSpeed = CurrentMove->LungeDistance / RealDur;
		}
		break;
	case ECombatWindow::Invulnerable: InvulnRemaining = FMath::Max(InvulnRemaining, Duration); break;
	}
}

void UCombatComponent::EndWindow(ECombatWindow Type)
{
	switch (Type)
	{
	case ECombatWindow::Hit: bHitWindow = false; break;
	case ECombatWindow::Combo: bComboWindow = false; break;
	case ECombatWindow::Lunge: bLungeWindow = false; break;
	default: break;
	}
}

// ------------------------------------------------------------------ tick

void UCombatComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!OwnerChar) return;

	StateTime += DeltaTime;
	if (InvulnRemaining < 50.f) InvulnRemaining = FMath::Max(0.f, InvulnRemaining - DeltaTime);
	SkillCooldownRemaining = FMath::Max(0.f, SkillCooldownRemaining - DeltaTime);

	switch (State)
	{
	case ECombatState::Attacking:
	{
		// turn into the target before the swing connects, then commit
		if (Target.IsValid() && !bLandedHit && !bHitWindow)
		{
			const FVector To = (Target->GetActorLocation() - OwnerChar->GetActorLocation()).GetSafeNormal2D();
			if (!To.IsNearlyZero())
			{
				const FRotator R = FMath::RInterpTo(OwnerChar->GetActorRotation(), To.Rotation(), DeltaTime, 22.f);
				OwnerChar->SetActorRotation(FRotator(0, R.Yaw, 0));
			}
		}
		if (bLungeWindow && CurrentMove)
		{
			float Step = LungeSpeed * DeltaTime;
			if (Target.IsValid() && !CurrentMove->bPierce)
			{
				const float Dist = FVector::Dist2D(Target->GetActorLocation(), OwnerChar->GetActorLocation());
				Step = FMath::Clamp(Dist - 170.f, 0.f, Step); // stop just short of the target
			}
			OwnerChar->AddActorWorldOffset(OwnerChar->GetActorForwardVector() * Step, true);
		}
		if (bHitWindow) ResolveHits();
		// after the combo window closes, stick input cancels the recovery
		if (bComboWasOpen && !bComboWindow && !bHitWindow && !bIsEnemy && !MoveIntent.IsNearlyZero())
		{
			if (UAnimInstance* Anim = OwnerChar->GetMesh()->GetAnimInstance()) Anim->Montage_Stop(0.25f, CurrentMove ? CurrentMove->Montage.Get() : nullptr);
			ReturnToFree();
		}
		break;
	}
	case ECombatState::Dodging:
	{
		const float K = FMath::Clamp(StateTime / DodgeDuration, 0.f, 1.f);
		// fast burst, soft landing; integrates to exactly DodgeDistance
		const float Speed = DodgeDistance * 2.6f * FMath::Pow(1.f - K, 1.6f) / DodgeDuration;
		OwnerChar->AddActorWorldOffset(DodgeDir * Speed * DeltaTime, true);
		if (StateTime >= DodgeDuration) ReturnToFree();
		break;
	}
	case ECombatState::HitReact:
		if (StateTime >= HitReactTime) ReturnToFree();
		break;
	default: break;
	}

	ProcessBuffer();
}

// ------------------------------------------------------------------ hits

bool UCombatComponent::InShape(const UCombatMoveData* Move, const FVector& Point, float Slack) const
{
	const FVector Origin = OwnerChar->GetActorLocation();
	const FVector Fwd = OwnerChar->GetActorForwardVector().GetSafeNormal2D();
	if (Move->Shape == ECombatHitShape::Radius)
	{
		const FVector C = Origin + Fwd * Move->CenterForward;
		return FVector::Dist2D(C, Point) <= Move->Radius + Slack;
	}
	const FVector To = (Point - Origin);
	const float Dist = To.Size2D();
	if (Dist > Move->Range + Slack) return false;
	if (Dist < 130.f) return true;
	const float CosHalf = FMath::Cos(FMath::DegreesToRadians(Move->ArcDegrees * 0.5f + 10.f));
	return FVector::DotProduct(To.GetSafeNormal2D(), Fwd) >= CosHalf;
}

void UCombatComponent::ResolveHits()
{
	if (!CurrentMove || !Subsystem.IsValid()) return;
	TArray<AActor*> Struck;
	for (const TWeakObjectPtr<UCombatComponent>& W : Subsystem->GetComponents())
	{
		UCombatComponent* V = W.Get();
		if (!V || V == this || V->bIsEnemy == bIsEnemy || V->State == ECombatState::Dead || !V->OwnerChar) continue;
		if (HitThisWindow.Contains(V->GetOwner())) continue;

		const float VictimRadius = V->OwnerChar->GetCapsuleComponent() ? V->OwnerChar->GetCapsuleComponent()->GetScaledCapsuleRadius() : 40.f;
		// a victim mid-dodge is judged where the dodge started, so a well-timed
		// dodge away from the blade still registers as a perfect dodge
		const bool bEarlyDodge = V->State == ECombatState::Dodging && V->StateTime < V->PerfectWindow;
		const FVector P = bEarlyDodge ? V->DodgeStart : V->OwnerChar->GetActorLocation();
		if (!InShape(CurrentMove, P, VictimRadius + (bEarlyDodge ? 80.f : 0.f))) continue;

		HitThisWindow.Add(V->GetOwner());
		const bool bCrit = !bIsEnemy && FMath::FRand() < CurrentMove->CritChance;
		const float Damage = FMath::RoundToFloat(CurrentMove->Damage * FMath::FRandRange(0.9f, 1.1f) * (bCrit ? CurrentMove->CritMultiplier : 1.f)
			* (!bIsEnemy && Subsystem->IsSlowMotionActive() ? 1.3f : 1.f));
		FVector Dir = (V->OwnerChar->GetActorLocation() - OwnerChar->GetActorLocation()).GetSafeNormal2D();
		if (Dir.IsNearlyZero()) Dir = OwnerChar->GetActorForwardVector();

		if (!V->ReceiveStrike(this, CurrentMove, Damage, Dir)) continue;

		bLandedHit = true;
		Struck.Add(V->GetOwner());
		if (!bIsEnemy) Energy = FMath::Min(100.f, Energy + CurrentMove->EnergyGain);

		const FVector HitLoc = V->OwnerChar->GetActorLocation() + FVector(0, 0, 40) - Dir * VictimRadius;
		if (CurrentMove->HitEffect) UNiagaraFunctionLibrary::SpawnSystemAtLocation(this, CurrentMove->HitEffect, HitLoc, Dir.Rotation());
		if (CurrentMove->HitSound) UGameplayStatics::PlaySoundAtLocation(this, CurrentMove->HitSound, HitLoc);
		OnHit.Broadcast(V->GetOwner(), Damage, bCrit, HitLoc, CurrentMove);
	}

	if (Struck.Num() > 0)
	{
		Struck.Add(GetOwner());
		Subsystem->HitStop(Struck, CurrentMove->HitStop * (Struck.Num() > 2 ? 1.2f : 1.f));
		if (CurrentMove->HitShake)
		{
			// shake whichever player camera is involved
			for (AActor* A : Struck)
			{
				if (APawn* Pawn = Cast<APawn>(A))
				{
					if (APlayerController* PC = Cast<APlayerController>(Pawn->GetController()))
						PC->ClientStartCameraShake(CurrentMove->HitShake, CurrentMove->ShakeScale);
				}
			}
		}
	}
}

bool UCombatComponent::ReceiveStrike(UCombatComponent* Attacker, const UCombatMoveData* Move, float Damage, const FVector& Dir)
{
	if (State == ECombatState::Dead || !OwnerChar) return false;

	if (!bIsEnemy && State == ECombatState::Dodging && StateTime < PerfectWindow)
	{
		if (Subsystem.IsValid()) Subsystem->EnemySlowMotion(PerfectSlowScale, PerfectSlowDuration);
		InvulnRemaining = FMath::Max(InvulnRemaining, 0.6f);
		Energy = FMath::Min(100.f, Energy + 22.f);
		OnPerfectDodge.Broadcast(Attacker ? Attacker->GetOwner() : nullptr);
		return false;
	}
	if (IsInvulnerable()) return false;

	Health -= Damage;
	OnDamaged.Broadcast(Damage, Attacker ? Attacker->GetOwner() : nullptr);

	const bool bArmored = bIsEnemy && State == ECombatState::Attacking && SuperArmor > 0.f && !Move->bBreaksArmor;
	const float KB = Move->Knockback * (bArmored ? 0.25f : 1.f);
	OwnerChar->LaunchCharacter(Dir * KB + FVector(0, 0, bArmored ? 0.f : Move->Launch), true, Move->Launch > 0.f && !bArmored);

	if (Health <= 0.f) { Die(Dir); return true; }

	if (bArmored)
	{
		ArmorDamage += Damage;
		if (ArmorDamage < SuperArmor) return true;
	}

	State = ECombatState::HitReact;
	StateTime = 0.f;
	CurrentMove = nullptr;
	bComboWindow = bHitWindow = bLungeWindow = false;
	LockMovement(true);
	if (bIsEnemy && Subsystem.IsValid()) Subsystem->ReleaseToken(this);
	if (!bIsEnemy) InvulnRemaining = FMath::Max(InvulnRemaining, 0.55f);
	if (HitReacts.Num() > 0)
	{
		if (UAnimInstance* Anim = OwnerChar->GetMesh()->GetAnimInstance())
			Anim->Montage_Play(HitReacts[FMath::RandRange(0, HitReacts.Num() - 1)], 1.35f);
	}
	return true;
}

void UCombatComponent::Die(const FVector& Dir)
{
	State = ECombatState::Dead;
	CurrentMove = nullptr;
	LockMovement(true);
	if (Subsystem.IsValid()) Subsystem->ReleaseToken(this);
	if (DeathMontage)
	{
		if (UAnimInstance* Anim = OwnerChar->GetMesh()->GetAnimInstance()) Anim->Montage_Play(DeathMontage, 1.2f);
	}
	if (UCapsuleComponent* Cap = OwnerChar->GetCapsuleComponent()) Cap->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore);
	OnDeath.Broadcast();
}

AActor* UCombatComponent::PickTarget(float MaxRange) const
{
	if (!Subsystem.IsValid() || !OwnerChar) return nullptr;
	const FVector Pref = MoveIntent.IsNearlyZero() ? OwnerChar->GetActorForwardVector().GetSafeNormal2D() : MoveIntent;
	AActor* Best = nullptr;
	float BestScore = -BIG_NUMBER;
	for (const TWeakObjectPtr<UCombatComponent>& W : Subsystem->GetComponents())
	{
		const UCombatComponent* V = W.Get();
		if (!V || V->bIsEnemy == bIsEnemy || V->State == ECombatState::Dead || !V->GetOwner()) continue;
		const FVector To = V->GetOwner()->GetActorLocation() - OwnerChar->GetActorLocation();
		const float Dist = To.Size2D();
		if (Dist > MaxRange) continue;
		const float Align = Dist > 1.f ? FVector::DotProduct(To.GetSafeNormal2D(), Pref) : 1.f;
		if (Align < -0.2f && Dist > 250.f) continue;
		const float Score = Align * 2.2f - Dist / 100.f * 0.45f;
		if (Score > BestScore) { BestScore = Score; Best = V->GetOwner(); }
	}
	return Best;
}
