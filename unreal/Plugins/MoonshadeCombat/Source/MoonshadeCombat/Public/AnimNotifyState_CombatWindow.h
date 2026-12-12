#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimNotifies/AnimNotifyState.h"
#include "CombatComponent.h"
#include "AnimNotifyState_CombatWindow.generated.h"

// Place on an attack montage to mark when the blade can hit, when the next
// press chains, when the character steps forward, or when it is invulnerable.
UCLASS(meta = (DisplayName = "Combat Window"))
class MOONSHADECOMBAT_API UAnimNotifyState_CombatWindow : public UAnimNotifyState
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Combat")
	ECombatWindow Window = ECombatWindow::Hit;

	virtual void NotifyBegin(USkeletalMeshComponent* MeshComp, UAnimSequenceBase* Animation, float TotalDuration, const FAnimNotifyEventReference& EventReference) override;
	virtual void NotifyEnd(USkeletalMeshComponent* MeshComp, UAnimSequenceBase* Animation, const FAnimNotifyEventReference& EventReference) override;
	virtual FString GetNotifyName_Implementation() const override;
};
