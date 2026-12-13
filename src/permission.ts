import router from './router'

router.beforeEach((to) => {
  if (!to.meta.public && !sessionStorage.getItem('token'))
    return { name: 'login' }
})
