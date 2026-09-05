import { type VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import { useAppContext } from './use_app_context.hook';

type Props = {
  navRight?: VNode<any>,
}

export const useAppLayout = (props: Props) => {
  const appContext = useAppContext()

  useEffect(() => {
    appContext.navRight.value = props.navRight

    return () => {
      appContext.navRight.value = null
    }
  }, [])
}
