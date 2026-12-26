import { useForm, type SubmitHandler } from 'react-hook-form';
import cn from 'classnames';
import { useChatManager } from '../domain/models/use_chat_manager.model';

type Inputs = {
	name: string;
	seed: string;
};

type Props = {
  onSubmit: SubmitHandler<Inputs>
}

export const NewChatForm = (props: Props) => {
  const {
    getValues,
    setValue,
    handleSubmit,
    register,
    formState: { errors },
  } = useForm<Inputs>();
  const chatManager = useChatManager();

	const handleClickGenerate = async () => {
		setValue('seed', await chatManager.generateSeed());
	};

	const handleClickCopy = async () => {
		await navigator.clipboard.writeText(getValues('seed'));
	};

	const handleClickPaste = async () => {
		setValue('seed', await navigator.clipboard.readText());
	};

  return (
    <form class="flex flex-1 justify-center flex-col min-w-xs" onSubmit={handleSubmit(props.onSubmit)}>
      <div class="fieldset">
        <legend class="fieldset-legend">Имя</legend>
        <input type="text" placeholder="Ваше имя" class="input w-full" {...register('name')} />
        <p class="label">Если оставить поле пустым, имя сгенерируется автоматически</p>
      </div>
      <div class="flex flex-col gap-2">
        <div class="fieldset">
          <legend class="fieldset-legend">Фраза шифрования</legend>
          <textarea
            class={cn('textarea w-full', { 'textarea-error': errors.seed })}
            placeholder="Любой набор слов"
            rows={4}
            minLength={1}
            {...register('seed', { required: true })}
          />
          <p class="label">Это кодавая фраза, она шифрует все.</p>
        </div>
        <button type="button" class="btn btn-soft btn-warning" onClick={handleClickGenerate}>
          сгенерировать
        </button>
        <div class="join">
          <button
            type="button"
            class="join-item flex-1 btn btn-soft btn-info"
            onClick={handleClickPaste}
          >
            вставить
          </button>
          <button
            type="button"
            class="join-item flex-1 btn btn-soft btn-secondary"
            onClick={handleClickCopy}
          >
            копировать
          </button>
        </div>
      </div>
      <button type="submit" class="btn btn-success mt-4">
        начать
      </button>
    </form>
  )
}
